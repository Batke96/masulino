"use client";

import { useState, useEffect, useRef, type CSSProperties, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { LayoutGrid, Sparkles, BookOpen, CalendarDays, Users, Ticket, Cake, ChartLine, Coffee, Globe, CloudRain, Sun, CloudSun, Cloud, Bell, Search, ChevronDown, Plus, Settings2, Clock3, Check, CheckCheck, CircleHelp, X, Send, ShieldCheck, CircleCheck, History, Pause, Play, RotateCcw, MapPin, ExternalLink, ScanLine, CreditCard, Heart, Menu, SlidersHorizontal, CalendarCheck, Info, Mail, Smartphone, Target, TrendingUp, Pencil, Command as CommandIcon, PanelLeftClose, PanelLeftOpen, LogOut, FolderOpen, ClipboardList, Package, Settings, UserRound, KeyRound, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { Block } from "@/components/ui/block";
import { JellyButton } from "@/components/ui/jelly-button";
import { JellyRadio } from "@/components/ui/jelly-radio";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import { Sheet, SheetContent, SheetTitle, SheetDescription, SheetClose } from "@/components/ui/sheet";
import { Sidebar, SidebarProvider, SidebarContent, SidebarHeader, SidebarFooter, useSidebar } from "@/components/ui/sidebar";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BookingKindFilter, type BookingKind } from "@/components/booking/booking-kind-filter";
import { PeriodToggle } from "@/components/booking/period-toggle";
import { GlideSelect } from "@/components/ui/glide-select";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { ThemeSwitch } from "@/components/theme-switch";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import {
  cancelBooking,
  enableWorkspaceFromEnv,
  fetchBootstrap,
  fetchPackages,
  fetchReports,
  fetchReservationSpan,
  fetchSectionBookings,
  fetchTeamLive,
  fetchUpcomingBookings,
  isWorkspaceMode,
  type BookingViewModel,
  type FamilyRow,
  type PackageOption,
  type TeamLive,
} from "@/lib/workspace/client";
import { PosDashboard } from "@/components/reports/pos-dashboard";
import { StaffAccess, useStaffIdentity, type StaffIdentity } from "@/app/staff-access";
import { appVisible, viewVisible } from "@/lib/workspace/capabilities";
import { mergeAppOrder, moveAppByOffset, moveAppToIndex, readAppOrder, writeAppOrder } from "@/lib/workspace/app-order";
import { shownBookings } from "@/lib/workspace/shown-bookings";
import { TableFloor } from "@/components/booking/table-floor";
import { OccupancyPanel } from "@/components/booking/occupancy-panel";
import { NewBookingDialog } from "@/components/booking/new-booking-dialog";
import { ItWorkspace } from "@/components/it/it-workspace";
import { PostApp } from "@/components/post/post-app";
import { ItUsers } from "@/components/it/it-users";
import { PasswordChangeDialog } from "@/components/account/password-change-dialog";
import { PersonalWorkspace } from "@/components/personal/personal-workspace";
import "./nav-sections.css";
import { TagesmappeApp } from "@/components/tagesmappe/tagesmappe-app";
import type { SpanBooking } from "@/lib/reports/booking-window";
import { FeedbackWidget } from "@/components/feedback/feedback-widget";
import { KpiCard } from "@/components/ui/kpi-card";
import { BookingSchedule, type ScheduleRow } from "@/components/booking/booking-lists";
import { BookingDetail } from "@/components/booking/booking-detail";
import { GuestEditPage } from "@/components/booking/guest-edit";
import { focusViewCardTitle } from "@/components/booking/view-card";
import { BookingRequests } from "@/components/booking/booking-requests";
import { DataTable, type DataColumn } from "@/components/data-table";
import { visitSortKey } from "@/lib/tables/sort";
import { browserLocalDate, formatDayLabel, periodCovers, periodDates, periodLabel, type BookingPeriod } from "@/lib/booking/period";
import { weekDates } from "@/lib/reports/dates";
import { deltaAgainstPrevious, historyCaption, historyDates, seriesForDates } from "@/lib/booking/kpi-series";

type Scenario = "rain" | "sun" | "full";
type Suggestion = "weather" | "return" | "team";
type AgentState = "pending" | "planned" | "snoozed";
type AppPhase = "MVP" | "Phase 2" | "Phase 3" | "Optional";
type AppId = "bookings" | "mappe" | "tickets" | "families" | "team" | "reports" | "campaigns" | "bistro" | "portal" | "it" | "post" | "accounts" | "customers" | "betrieb";
type View = "today" | "agents" | "knowledge" | "concept" | AppId;
type ChatMessage = { role: "user" | "assistant"; text: string; kind?: string };
type AppTile = { id: AppId; name: string; description: string; icon: LucideIcon; color: string; meta: string; phase?: AppPhase };
const apps: AppTile[] = [
  { id:"bookings", name:"Buchungen", description:"Reservierungen, Geburtstage & Tische", icon:CalendarDays, color:"violet", meta:"24 heute", phase:"MVP" },
  { id:"team", name:"Personal", description:"Dienstplan, Verfügbarkeit & Zeiterfassung", icon:Users, color:"green", meta:"6 im Einsatz", phase:"Phase 2" },
  { id:"reports", name:"Auswertungen", description:"Umsatz, Trends & Wirtschaftlichkeit", icon:ChartLine, color:"amber", meta:"September 2026", phase:"Phase 2" },
  { id:"customers", name:"Kunden & Marketing", description:"Kundenhistorie, Erinnerungen, Aktionen", icon:Heart, color:"pink", meta:"Familien & Aktionen", phase:"Phase 3" },
  { id:"betrieb", name:"Betrieb", description:"Checklisten, Aufgaben & Instandhaltung", icon:ClipboardList, color:"blue", meta:"Checklisten", phase:"Phase 3" },
  { id:"bistro", name:"Gastro & Lager", description:"Bestände, Bedarfsplanung & Einkauf", icon:Package, color:"orange", meta:"Beispielbestand", phase:"Optional" },
  { id:"accounts", name:"Benutzer", description:"Konten am Standort", icon:UserRound, color:"blue", meta:"Konten" },
  { id:"post", name:"Post", description:"Postfach, automatische Mails und Bilder", icon:Mail, color:"blue", meta:"info@masulino.de" },
  { id:"it", name:"Verwaltung & Einstellungen", description:"Standort, Raumplan, Preise, Regeln & Rechte", icon:Settings, color:"blue", meta:"Standort & Rechte" },
];
const liveTileIds = new Set<AppId>(["bookings", "mappe", "team", "reports"]);

function isAppId(value: unknown): value is AppId {
  return apps.some((app) => app.id === value);
}

type AppDragLayout = {
  id: AppId;
  from: number;
  target: number;
  step: number;
  grabY: number;
  mids: number[];
  float: HTMLElement | null;
};

function appButtons(): HTMLElement[] {
  return [...document.querySelectorAll("#meine-apps [data-app-id]")].filter((node): node is HTMLElement => node instanceof HTMLElement);
}

function indexForPointer(layout: AppDragLayout, y: number): number {
  let target = 0;
  for (let index = 0; index < layout.mids.length; index += 1) {
    if (y > (layout.mids[index] ?? 0)) target = index + 1;
  }
  if (target > layout.from) target -= 1;
  return Math.max(0, Math.min(layout.mids.length - 1, target));
}

function shiftAppRows(layout: AppDragLayout) {
  const buttons = appButtons();
  buttons.forEach((button, index) => {
    if (index === layout.from) {
      button.style.transform = "";
      return;
    }
    let shift = 0;
    if (layout.from < layout.target && index > layout.from && index <= layout.target) shift = -layout.step;
    if (layout.from > layout.target && index >= layout.target && index < layout.from) shift = layout.step;
    button.style.transform = shift ? `translateY(${shift}px)` : "";
  });
}

function clearAppDrag(layout: AppDragLayout | null) {
  layout?.float?.remove();
  for (const button of appButtons()) button.style.transform = "";
}

function orderedAppIds(capabilities: StaffIdentity["capabilities"] | null): AppId[] {
  return apps.filter((app) => appVisible(app.id, capabilities)).map((app) => app.id);
}

function defaultPinnedIds(capabilities: StaffIdentity["capabilities"] | null): AppId[] {
  return orderedAppIds(capabilities).slice(0, 6);
}

function pinStorageKey(email: string): string {
  return `masulino.pinned-apps:${email}`;
}

function readPinnedIds(email: string, capabilities: StaffIdentity["capabilities"] | null): AppId[] {
  const allowed = new Set(orderedAppIds(capabilities));
  if (typeof window === "undefined") return defaultPinnedIds(capabilities);
  try {
    const raw = window.localStorage.getItem(pinStorageKey(email));
    if (!raw) return defaultPinnedIds(capabilities);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaultPinnedIds(capabilities);
    return parsed.filter((id): id is AppId => isAppId(id) && allowed.has(id));
  } catch {
    return defaultPinnedIds(capabilities);
  }
}

function monthLabel(localDate: string): string {
  const [year, month] = localDate.split("-").map(Number);
  if (!year || !month) return "—";
  return new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function scheduleFrom(row: { id: string; time: string; name: string; detail: string; type: string; date?: string; tables?: string[]; childrenCount?: number; toddlerCount?: number; adultCount?: number; version?: number; reference?: string; honoreeFirstName?: string; adultFlatRate?: boolean; mails?: ScheduleRow["mails"] }, checked: boolean): ScheduleRow {
  const children = typeof row.childrenCount === "number" ? row.childrenCount : Number(/(\d+)\s+Kinder/.exec(row.detail)?.[1] ?? 0);
  const adults = typeof row.adultCount === "number" ? row.adultCount : Number(/(\d+)\s+Erwachsene/.exec(row.detail)?.[1] ?? 0);
  const tableLabel = row.tables && row.tables.length > 0 ? row.tables.join(", ") : (row.detail.split("·")[0]?.trim() || "—");
  return {
    id: row.id,
    kind: row.type === "Geburtstag" ? "geburtstag" : "kita",
    date: row.date ?? "",
    time: row.time,
    name: row.name,
    reference: row.reference ?? "",
    honoree: row.honoreeFirstName ?? "",
    children,
    toddlers: typeof row.toddlerCount === "number" ? row.toddlerCount : 0,
    adults,
    adultFlatRate: row.adultFlatRate === true,
    tableLabel,
    checkedIn: checked,
    version: row.version,
    mails: row.mails,
  };
}

function onDutyCount(team: TeamLive, localDate: string): number {
  const shifts = team.week?.published?.shifts ?? [];
  const people = new Set<string>();
  for (const shift of shifts) {
    if (shift.localDate !== localDate) continue;
    people.add(shift.displayName ?? shift.id);
  }
  return people.size;
}
const scenarios = {
  rain: { title:"Draußen Regen.\nDrinnen Möglichkeiten.", description:"Morgen wird’s nass. Dein Wetter-Agent hat eine gute Idee für den ruhigen Vormittag.", temperature:"12°", rain:"90 %", occupancy:58, opportunity:"18–26", label:"Regen", icon:CloudRain, agentTitle:"Regen? Ein guter Anlass.", agentCopy:"184 passende Familien. Freie Plätze morgen Vormittag. Eine Einladung ist vorbereitet.", campaign:"Regen draußen. Spielzeit drinnen.", forecast:[14,12,15,16], series:[24,36,48,58,55,72,88,92,76,42] },
  sun: { title:"Sonne im Freien.\nIdeen für drinnen.", description:"Morgen bleibt es ruhig. Lade Familien gezielt zum entspannten Spielen am späten Nachmittag ein.", temperature:"24°", rain:"10 %", occupancy:32, opportunity:"8–14", label:"Sonne", icon:Sun, agentTitle:"Ein ruhiger Nachmittag wartet.", agentCopy:"96 passende Familien. Ein kleiner Club-Vorteil für morgen ab 16 Uhr ist vorbereitet.", campaign:"Euer entspannter Spielnachmittag.", forecast:[22,24,23,21], series:[18,22,27,34,35,32,30,26,24,15] },
  full: { title:"Volles Haus.\nAlles gut vorbereitet.", description:"Morgen erwarten wir viele Gäste. Dein Agent pausiert Werbung und lenkt den Blick auf dein Team.", temperature:"11°", rain:"95 %", occupancy:96, opportunity:"0", label:"Volles Haus", icon:CloudRain, agentTitle:"Werbung pausiert. Kapazität schützen.", agentCopy:"96 % erwartete Auslastung. Keine zusätzliche Kampagne; Warteliste und Besetzung prüfen.", campaign:"Kapazität zuerst", forecast:[14,11,13,15], series:[58,72,85,96,98,96,94,90,82,60] },
};
type SampleBooking = { id: string; time: string; name: string; detail: string; type: string; color: string };
const reservations: SampleBooking[] = [];
const knowledge = [
  {title:"Geburtstage & Pakete",text:"Im Demo-Angebot enthalten: 3 Stunden Spielzeit, ein dekorierter Tisch, Wasser und ein Kindermenü. Eine erwachsene Begleitperson bleibt vor Ort.",icon:Cake},
  {title:"Club & Treuepunkte",text:"Demo-Regel: 1 Punkt je Euro Eintritt. Ab 100 Punkten gibt es einen 5-€-Vorteil. Bistro-Umsatz und eingelöste Vorteile zählen nicht mit.",icon:Heart},
  {title:"Wetter & Kapazität",text:"Eine Kampagne wird nur vorgeschlagen, wenn nach erwarteten spontanen Besuchen noch Kapazität frei ist. Ab 85 % erwarteter Auslastung bleiben zusätzliche Einladungen aus.",icon:CloudRain},
  {title:"Familien wieder einladen",text:"Demo-Segment: mindestens 60 Tage ohne Besuch, Kontaktfreigabe vorhanden, keine Nachricht in den letzten 14 Tagen und keine bevorstehende Buchung.",icon:Users},
];

function occupancyFallback(rows: ReadonlyArray<{ id: string; time?: string; name?: string; detail?: string; type?: string; status?: string; packageName?: string; childrenCount?: number; toddlerCount?: number; adultCount?: number; tables?: string[] }>, date: string): SpanBooking[] {
  return rows.map((row) => ({
    id: row.id,
    localDate: date,
    localTime: row.time ?? "",
    status: row.status ?? "confirmed",
    organizerName: row.name ?? "",
    packageName: row.packageName ?? row.type ?? "",
    party: row.type === "Geburtstag",
    childrenCount: typeof row.childrenCount === "number" ? row.childrenCount : Number(/(\d+)\s+Kinder/.exec(row.detail ?? "")?.[1] ?? 0),
    toddlerCount: typeof row.toddlerCount === "number" ? row.toddlerCount : 0,
    adultCount: typeof row.adultCount === "number" ? row.adultCount : Number(/(\d+)\s+Erwachsene/.exec(row.detail ?? "")?.[1] ?? 0),
    tables: row.tables ?? [],
    bookedValueMinor: 0,
    currency: "EUR",
  }))
}
function Pill({children, tone="neutral"}:{children:React.ReactNode;tone?:string}){return <span className={"pill "+tone}>{children}</span>}
type FamilyListRow = { n: string; t: string; p: number; s: boolean; l: boolean };
const familyColumns: DataColumn<FamilyListRow>[] = [
  { id: "name", label: "Name", kind: "text", raw: (row) => row.n, text: (row) => row.n, render: (row) => <strong>{row.n}</strong> },
  { id: "visit", label: "Letzter Besuch", kind: "number", raw: (row) => visitSortKey(row.t), text: (row) => row.t },
  { id: "points", label: "Club-Punkte", kind: "number", raw: (row) => row.p, text: (row) => String(row.p) },
  { id: "consent", label: "Kontaktfreigabe", kind: "boolean", raw: (row) => row.s, text: (row) => (row.s ? "Freigegeben" : "Keine Freigabe"), render: (row) => <Pill tone={row.s ? "green" : "neutral"}>{row.s ? "Freigegeben" : "Keine Freigabe"}</Pill> },
];
function IconTile({icon:Icon,color="orange",small=false}:{icon:LucideIcon;color?:string;small?:boolean}){return <span className={"icon-tile "+color+(small?" small":"")}><Icon size={small?18:23} strokeWidth={1.8}/></span>}
function Choice({value,onChange,items,label}:{value:string;onChange:(v:string)=>void;items:{value:string;label:string}[];label:string}){return <GlideSelect options={items} value={value} onChange={onChange} showTags={false} ariaLabel={label} align="right"/>}
function CloseDialog(){return <DialogClose asChild><JellyButton variant="icon" className="modal-close" aria-label="Schließen"><X size={16} strokeWidth={1.8} aria-hidden="true"/></JellyButton></DialogClose>}
function MobileNavTrigger(){
  const {isMobile,openMobile,toggleSidebar}=useSidebar();
  if(!isMobile) return null;
  return <JellyButton variant="icon" className="mobile-nav-trigger" aria-expanded={openMobile} aria-label={openMobile?"Leiste schließen":"Leiste öffnen"} onClick={toggleSidebar}>{openMobile?<PanelLeftClose size={16} strokeWidth={1.8}/>:<PanelLeftOpen size={16} strokeWidth={1.8}/>}</JellyButton>;
}

function SidebarTip({label,enabled,children}:{label:string;enabled:boolean;children:ReactElement}){
  if(!enabled) return children;
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side="right" sideOffset={8}>{label}</TooltipContent></Tooltip>;
}
function sectionActive(id: AppId | "today", view: View): boolean {
  if (id === "customers") return view === "families" || view === "campaigns" || view === "customers";
  return view === id;
}

function Navigation({view,onNavigate,staff}:{view:View;onNavigate:(view:View)=>void;staff:StaffIdentity|null}){
  const {setOpenMobile,mode,isMobile,toggleSidebar} = useSidebar();
  const iconMode=mode==="icon";
  const capabilities=staff?.capabilities??null;
  const go=(v:View)=>{onNavigate(v);setOpenMobile(false)};
  const openSection=(id: AppId | "today")=>{
    if(id==="customers"){
      go(appVisible("families", capabilities) ? "families" : "campaigns");
      return;
    }
    go(id);
  };
  const workspace={id:"today" as const, name:"Übersicht", description:"Dein Chef-Dashboard", icon:LayoutGrid};
  const menuApps=apps.filter((app)=>app.id!=="it"&&appVisible(app.id, capabilities));
  const visibleMenuIds=menuApps.map((app)=>app.id);
  const orderKey=staff?.email??"demo";
  const capabilityKey=staff?[staff.capabilities.bookings,staff.capabilities.families,staff.capabilities.team,staff.capabilities.reports,staff.capabilities.campaigns,staff.capabilities.portal,staff.capabilities.it,staff.capabilities.accounts,staff.capabilities.operations].join(","):"demo";
  const [appOrder,setAppOrder]=useState<AppId[]>(visibleMenuIds);
  const appOrderRef=useRef(appOrder);
  const dragRef=useRef<{id:AppId;pointerId:number;x:number;y:number;active:boolean;hold:number|null}|null>(null);
  if(!dragRef.current?.active) appOrderRef.current=appOrder;
  const skipClickRef=useRef(false);
  const dragCleanupRef=useRef<(() => void) | null>(null);
  const dragLayoutRef=useRef<AppDragLayout | null>(null);
  const [draggingId,setDraggingId]=useState<AppId|null>(null);
  const [orderNote,setOrderNote]=useState("");
  const adminApp=apps.find((app)=>app.id==="it");
  const showAdmin=Boolean(adminApp&&appVisible("it", capabilities));
  const [passwordOpen, setPasswordOpen] = useState(false);
  const profileName=staff?.name??"Peed";
  const profileRole=staff?staff.roleLabel:"Betriebsleitung · Demo";
  const locationName=staff?staff.locationName:"Dein Spielraum";
  const tenantName=staff?staff.tenantName:"Masulino · Hauptstandort";
  const orderedMenuApps=mergeAppOrder(appOrder, visibleMenuIds).map((id)=>menuApps.find((app)=>app.id===id)).filter((app):app is AppTile=>Boolean(app));
  useEffect(()=>{
    const visible=apps.filter((app)=>app.id!=="it"&&appVisible(app.id, staff?.capabilities??null)).map((app)=>app.id);
    setAppOrder(readAppOrder(orderKey, visible, window.localStorage) as AppId[]);
  },[orderKey,capabilityKey]);
  useEffect(()=>()=>{
    if(dragRef.current?.hold) window.clearTimeout(dragRef.current.hold);
    dragCleanupRef.current?.();
    clearAppDrag(dragLayoutRef.current);
  },[]);
  function persistOrder(next:AppId[]){
    const merged=mergeAppOrder(next, visibleMenuIds) as AppId[];
    setAppOrder(merged);
    appOrderRef.current=merged;
    writeAppOrder(orderKey, merged, window.localStorage);
  }
  function announceMove(id:AppId, next:readonly string[]){
    const app=apps.find((item)=>item.id===id);
    const position=next.indexOf(id)+1;
    if(app&&position>0) setOrderNote(`${app.name} an Position ${position} von ${next.length}`);
  }
  function currentOrder(){
    return mergeAppOrder(appOrderRef.current, visibleMenuIds) as AppId[];
  }
  function stopTracking(){
    dragCleanupRef.current?.();
    dragCleanupRef.current=null;
  }
  function liftTile(id:AppId){
    const buttons=appButtons();
    const source=buttons.find((button)=>button.dataset.appId===id);
    if(!source) return;
    const rect=source.getBoundingClientRect();
    const tops=buttons.map((button)=>button.getBoundingClientRect().top);
    const from=buttons.indexOf(source);
    const step=from>=0&&from<tops.length-1?(tops[from+1]??rect.top)-rect.top:from>0?rect.top-(tops[from-1]??rect.top):rect.height;
    const float=source.cloneNode(true) as HTMLElement;
    float.classList.add("nav-drag-float");
    float.classList.remove("dragging","sorting","drop-target");
    float.removeAttribute("data-app-id");
    float.setAttribute("aria-hidden","true");
    float.tabIndex=-1;
    float.style.left=`${rect.left}px`;
    float.style.top=`${rect.top}px`;
    float.style.width=`${rect.width}px`;
    float.style.height=`${rect.height}px`;
    source.classList.add("dragging");
    (source.closest(".side-navigation")??document.body).appendChild(float);
    const drag=dragRef.current;
    dragLayoutRef.current={
      id,
      from:buttons.indexOf(source),
      target:buttons.indexOf(source),
      step:step||rect.height,
      grabY:(drag?.y??rect.top)-rect.top,
      mids:buttons.map((button)=>{
        const box=button.getBoundingClientRect();
        return box.top+box.height/2;
      }),
      float,
    };
  }
  function placeFloat(clientX:number, clientY:number){
    const layout=dragLayoutRef.current;
    if(!layout?.float) return;
    layout.float.style.top=`${clientY-layout.grabY}px`;
    const target=indexForPointer(layout, clientY);
    if(target===layout.target) return;
    layout.target=target;
    shiftAppRows(layout);
  }
  function activateDrag(id:AppId, pointerId:number){
    const drag=dragRef.current;
    if(!drag||drag.pointerId!==pointerId||drag.active) return;
    drag.active=true;
    skipClickRef.current=true;
    document.getElementById("meine-apps")?.classList.add("reordering");
    setDraggingId(id);
    liftTile(id);
  }
  function trackDrag(event:PointerEvent){
    const drag=dragRef.current;
    if(!drag||event.pointerId!==drag.pointerId) return;
    const distance=Math.hypot(event.clientX-drag.x, event.clientY-drag.y);
    if(!drag.active){
      if(event.pointerType==="touch"){
        if(distance>8){
          if(drag.hold) window.clearTimeout(drag.hold);
          stopTracking();
          dragRef.current=null;
        }
        return;
      }
      if(distance<8) return;
      activateDrag(drag.id, drag.pointerId);
    }
    placeFloat(event.clientX, event.clientY);
  }
  function finishDrag(){
    const drag=dragRef.current;
    const layout=dragLayoutRef.current;
    if(drag?.hold) window.clearTimeout(drag.hold);
    stopTracking();
    const next=drag?.active&&layout?moveAppToIndex(currentOrder(), layout.from, layout.target) as AppId[]:null;
    dragLayoutRef.current=null;
    dragRef.current=null;
    flushSync(()=>{
      if(next&&drag){
        persistOrder(next);
        announceMove(drag.id, next);
      }
      setDraggingId(null);
    });
    clearAppDrag(layout);
  }
  function endDrag(event:PointerEvent){
    const drag=dragRef.current;
    if(!drag||event.pointerId!==drag.pointerId) return;
    finishDrag();
  }
  function beginDrag(appId:AppId, event:React.PointerEvent<HTMLButtonElement>){
    if(event.button!==0) return;
    skipClickRef.current=false;
    stopTracking();
    if(dragRef.current?.hold) window.clearTimeout(dragRef.current.hold);
    const hold=event.pointerType==="touch"?window.setTimeout(()=>activateDrag(appId, event.pointerId),220):null;
    dragRef.current={id:appId,pointerId:event.pointerId,x:event.clientX,y:event.clientY,active:false,hold};
    const move=(next:PointerEvent)=>trackDrag(next);
    const end=(next:PointerEvent)=>endDrag(next);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    dragCleanupRef.current=()=>{
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }
  function entry(item:{id:AppId|"today";name:string;description:string;icon:LucideIcon;phase?:AppPhase}, sortable=false){
    const Icon=item.icon;
    const active=sectionActive(item.id, view);
    const label=item.phase?`${item.name}, ${item.description}, ${item.phase}`:`${item.name}, ${item.description}`;
    const appId=item.id;
    return <SidebarTip key={item.id} label={item.name} enabled={iconMode}><button type="button" draggable={false} className={"nav-item nav-entry"+(active?" active":"")+(sortable?" sorting":"")+(draggingId===appId?" dragging":"")} aria-label={label} aria-current={active?"page":undefined} aria-keyshortcuts={sortable?"Alt+ArrowUp Alt+ArrowDown":undefined} data-app-id={sortable?appId:undefined} onClick={()=>{if(skipClickRef.current){skipClickRef.current=false;return;}openSection(item.id);}} onPointerDown={sortable?(event)=>{if(!isAppId(appId))return;beginDrag(appId, event);}:undefined} onDragStart={sortable?(event)=>event.preventDefault():undefined} onKeyDown={sortable?(event)=>{if(!event.altKey||!isAppId(appId)||(event.key!=="ArrowUp"&&event.key!=="ArrowDown"))return;event.preventDefault();const next=moveAppByOffset(currentOrder(), appId, event.key==="ArrowUp"?-1:1) as AppId[];persistOrder(next);announceMove(appId, next);}:undefined}><Icon size={18} strokeWidth={1.8} aria-hidden="true"/><span className="nav-copy"><span className="nav-title">{item.name}</span><span className="nav-desc">{item.description}</span></span>{item.phase&&<span className={"nav-phase"+(item.phase==="MVP"?" mvp":"")}>{item.phase}</span>}</button></SidebarTip>;
  }
  return <><Sidebar className="side-navigation"><SidebarHeader className="brand-area"><button className="brand" onClick={()=>go("today")} aria-label="Masulino Startseite"><span className="brand-mark">m</span><span className="brand-word">masulino<span className="brand-dot">.</span></span></button>{!isMobile&&<Tooltip><TooltipTrigger asChild><JellyButton variant="icon" className="sidebar-toggle" aria-expanded={!iconMode} aria-label={iconMode?"Leiste ausklappen":"Leiste reduzieren"} onClick={toggleSidebar}>{iconMode?<PanelLeftOpen size={19} strokeWidth={1.8}/>:<PanelLeftClose size={19} strokeWidth={1.8}/>}</JellyButton></TooltipTrigger><TooltipContent side="right" sideOffset={8}>{iconMode?"Leiste ausklappen":"Leiste reduzieren"}</TooltipContent></Tooltip>}</SidebarHeader>
    <SidebarContent>
      {viewVisible("today", capabilities)&&<><div className="nav-label">ARBEITSRAUM</div><nav aria-label="Hauptnavigation">{entry(workspace)}</nav></>}
      {menuApps.length>0&&<><div className="nav-label second">MEINE APPS</div><nav id="meine-apps" className={draggingId?"reordering":undefined} aria-label="Meine Apps">{orderedMenuApps.map((app)=>entry(app, true))}<span className="sr-only" aria-live="polite">{orderNote}</span></nav></>}
      {showAdmin&&adminApp&&<nav className="nav-admin" aria-label="Verwaltung">{entry(adminApp)}</nav>}
    </SidebarContent>
    <SidebarFooter className="side-footer"><SidebarTip label="Dunkles Design" enabled={iconMode}><ThemeSwitch /></SidebarTip><SidebarTip label={`${profileName}. ${profileRole}`} enabled={iconMode}><div className="profile"><span className="avatar">{profileName.trim().charAt(0).toUpperCase()||"P"}</span><div><strong>{profileName}</strong><small>{profileRole}</small></div></div></SidebarTip><SidebarTip label={`${locationName}, ${tenantName}`} enabled={iconMode}><div className="workspace-name"><span className="workspace-icon"><MapPin size={17} strokeWidth={1.8}/></span><div>{locationName}<small>{tenantName}</small></div></div></SidebarTip>{staff&&<SidebarTip label="Passwort ändern" enabled={iconMode}><button className="nav-item" type="button" aria-label="Passwort ändern" onClick={()=>setPasswordOpen(true)}><KeyRound className="nav-icon-only" size={18} strokeWidth={1.8}/><span>Passwort ändern</span></button></SidebarTip>}{staff&&<SidebarTip label="Abmelden" enabled={iconMode}><button className="nav-item" type="button" aria-label="Abmelden" onClick={staff.signOut}><LogOut className="nav-icon-only" size={18} strokeWidth={1.8}/><span>Abmelden</span></button></SidebarTip>}</SidebarFooter>
  </Sidebar>{staff?<PasswordChangeDialog open={passwordOpen} onOpenChange={setPasswordOpen}/>:null}</>
}

function Workspace(){
 const staff=useStaffIdentity();
 const [view,setView]=useState<View>("today");
 const [scenario,setScenario]=useState<Scenario>("rain");
 const [states,setStates]=useState<Record<Suggestion,AgentState>>({weather:"pending",return:"pending",team:"pending"});
 const [enabled,setEnabled]=useState<Record<Suggestion,boolean>>({weather:true,return:true,team:true});
 const [campaign,setCampaign]=useState<Suggestion|null>(null);
 const [channel,setChannel]=useState("email");
 const [offer,setOffer]=useState("coffee");
 const [subject,setSubject]=useState("");
 const [message,setMessage]=useState("");
 const [sendTime,setSendTime]=useState("today");
 const [review,setReview]=useState(false);
 const [searchOpen,setSearchOpen]=useState(false);
 const [folderOpen,setFolderOpen]=useState(false);
 const [query,setQuery]=useState("");
 const [chatOpen,setChatOpen]=useState(false);
 const [chatInput,setChatInput]=useState("");
 const [messages,setMessages]=useState<ChatMessage[]>([]);
 const [thinking,setThinking]=useState(false);
 const [checkedIn,setCheckedIn]=useState<string[]>([]);
 const [hiddenBookings,setHiddenBookings]=useState<string[]>([]);
 const [bookingPeriod,setBookingPeriod]=useState<BookingPeriod>("today");
 const [bookingKind,setBookingKind]=useState<BookingKind>("all");
 const [spanBookings,setSpanBookings]=useState<SpanBooking[]|null>(null);
 const [occupancyWeek,setOccupancyWeek]=useState(0);
 const [occupancyState,setOccupancyState]=useState<"loading"|"ready"|"failed">("loading");
 const occupancyLoaded=useRef(false);
 const [browserDate,setBrowserDate]=useState<string|null>(null);
 const [rangeBookings,setRangeBookings]=useState<Array<BookingViewModel&{date:string}>|null>(null);
 const [rangeFailed,setRangeFailed]=useState(false);
 const [bookingRevision,setBookingRevision]=useState(0);
 const [familyFilter,setFamilyFilter]=useState("all");
 const [agentFilter,setAgentFilter]=useState("pending");
 const [rulesOpen,setRulesOpen]=useState(false);
 const [logs,setLogs]=useState<{title:string;detail:string}[]>([]);
 const [selectedArticle,setSelectedArticle]=useState<number|null>(null);
 const [detailBooking,setDetailBooking]=useState<string|null>(null);
 const [newBooking,setNewBooking]=useState(false);
 const [extraBookings,setExtraBookings]=useState<typeof reservations>([]);
 const [liveBookings,setLiveBookings]=useState<BookingViewModel[]|null>(null);
 const [priorDays,setPriorDays]=useState<Array<{date:string;type:string}>|null>(null);
 const [liveFamilies,setLiveFamilies]=useState<FamilyRow[]|null>(null);
 const [livePackages,setLivePackages]=useState<PackageOption[]|null>(null);
 const [liveReport,setLiveReport]=useState<{bookedValueMinor:number;currency:string;collectedPayments:{connected:boolean}}|null>(null);
 const [liveNotices,setLiveNotices]=useState<Array<{id:string;title:string;status:string}>|null>(null);
 const [liveAudienceCount,setLiveAudienceCount]=useState<number|null>(null);
 const [liveTeam,setLiveTeam]=useState<TeamLive|null|undefined>(undefined);
 const [venueDate,setVenueDate]=useState<string|null>(null);
 const [bookingsFailed,setBookingsFailed]=useState(false);
 const [familiesFailed,setFamiliesFailed]=useState(false);
 const [workspaceFailed,setWorkspaceFailed]=useState(false);
 const pinKey=staff?.email??"demo";
 const capabilityKey=staff?[staff.capabilities.bookings,staff.capabilities.families,staff.capabilities.team,staff.capabilities.reports,staff.capabilities.campaigns,staff.capabilities.portal,staff.capabilities.it,staff.capabilities.accounts,staff.capabilities.operations].join(","):"demo";
 const [pinnedIds,setPinnedIds]=useState<AppId[]>(()=>defaultPinnedIds(null));
 const [pinDraft,setPinDraft]=useState<AppId[]>([]);
 const [editingPins,setEditingPins]=useState(false);
 const [workspaceReady,setWorkspaceReady]=useState(false);
 const [sale,setSale]=useState(0);
 const [cart,setCart]=useState(0);
 const [reminder,setReminder]=useState(false);
 const bottomRef=useRef<HTMLDivElement>(null);
 const d=scenarios[scenario];
 const pending=(Object.keys(states) as Suggestion[]).filter(k=>states[k]==="pending"&&enabled[k]).length;
 const fixtureBookings=[...reservations,...extraBookings];
 const liveMode=isWorkspaceMode();
 const shown=shownBookings({liveMode, live:liveBookings, fixtures:fixtureBookings, hiddenIds:hiddenBookings});
 const allBookings=shown.rows;
 const canSeeBookings=!staff||staff.capabilities.bookings;
 const bookingsLoading=Boolean(canSeeBookings&&shown.loading&&!workspaceFailed&&!bookingsFailed);
 const dashboardBookings=(!canSeeBookings||bookingsLoading||(liveMode&&(workspaceFailed||bookingsFailed)))?[]:shown.rows;
 const dashboardBirthdays=dashboardBookings.filter((row)=>row.type==="Geburtstag").length;
 const anchorDate=venueDate??browserDate;
 const historyReady=!workspaceReady||priorDays!==null;
 const historyRows=anchorDate?[...(priorDays??[]),...dashboardBookings.map((row)=>({date:anchorDate,type:row.type}))]:[];
 const bookingSeries=canSeeBookings&&anchorDate&&historyReady&&!bookingsLoading?seriesForDates(historyDates(anchorDate),historyRows,false):undefined;
 const birthdaySeries=canSeeBookings&&anchorDate&&historyReady&&!bookingsLoading?seriesForDates(historyDates(anchorDate),historyRows,true):undefined;
 const occupancyRows=liveMode
  ?(spanBookings??[]).filter((row)=>!hiddenBookings.includes(row.id))
  :occupancyFallback(dashboardBookings, anchorDate??"");
 const bookingDayLabel=liveMode?"Heute":"Dienstag, 29. September";
 const canRemoveBooking=!staff||staff.capabilities.createBooking;
 async function removeReservation(id: string, version?: number, name?: string, time?: string){
  if(workspaceReady&&typeof version==="number"){
    const result=await cancelBooking({reservationId:id, expectedVersion:version});
    if(!result.ok){toast(result.reason);return false;}
    const who=name&&time?name+", "+time+". ":"";
    toast("Buchung storniert",{description:who+"Der Tisch ist frei."});
    setHiddenBookings((ids)=>ids.includes(id)?ids:[...ids,id]);
    setBookingRevision((value)=>value+1);
    return true;
  }
  setHiddenBookings((ids)=>ids.includes(id)?ids:[...ids,id]);
  toast("Buchung entfernt");
  return true;
 }
 function markCheckIn(id: string){
  const marked=checkedIn.includes(id);
  setCheckedIn((current)=>marked?current.filter((item)=>item!==id):[...current,id]);
  toast(marked?"Markierung entfernt":"Nur in dieser Ansicht markiert. Der Check-in wird nicht gespeichert.");
 }
 function reservationVersion(row: object){
  const version=(row as {version?: unknown}).version;
  return typeof version==="number"?version:undefined;
 }
 function openBookingCard(){
  if(!detailBooking) return null;
  const row=rangeBookings?.find((item)=>item.id===detailBooking)??allBookings.find((item)=>item.id===detailBooking);
  if(!row) return null;
  const extra=row as {status?: unknown; childrenCount?: unknown; toddlerCount?: unknown; adultCount?: unknown; tables?: unknown; date?: unknown; packageName?: unknown; honoreeFirstName?: unknown; adultFlatRate?: unknown; reference?: unknown; mails?: unknown};
  const tables=Array.isArray(extra.tables)?extra.tables.filter((item): item is string => typeof item==="string"):undefined;
  return {
    id:row.id,
    name:row.name,
    time:row.time,
    detail:row.detail,
    type:row.type,
    dateLabel:typeof extra.date==="string"?formatDayLabel(extra.date):liveMode?bookingDayLabel:"Dienstag, 29. September 2026",
    status:typeof extra.status==="string"?extra.status:undefined,
    childrenCount:typeof extra.childrenCount==="number"?extra.childrenCount:undefined,
    toddlerCount:typeof extra.toddlerCount==="number"?extra.toddlerCount:undefined,
    adultCount:typeof extra.adultCount==="number"?extra.adultCount:undefined,
    honoreeFirstName:typeof extra.honoreeFirstName==="string"?extra.honoreeFirstName:undefined,
    adultFlatRate:extra.adultFlatRate===true,
    reference:typeof extra.reference==="string"?extra.reference:undefined,
    packageName:typeof extra.packageName==="string"?extra.packageName:undefined,
    tables,
    mails:Array.isArray(extra.mails)?extra.mails.filter((item): item is {id:string; kind:string; label:string; sentAt:string} => Boolean(item)&&typeof item==="object"&&typeof (item as {id?: unknown}).id==="string"&&typeof (item as {label?: unknown}).label==="string"):undefined,
  };
 }
 const agentTitles={weather:d.agentTitle,return:"Zeit für ein Wiedersehen.",team:scenario==="full"?"Morgen braucht Verstärkung.":"Samstag wird’s lebhaft."};
 useEffect(()=>{if(view!=="mappe")return;setFolderOpen(true);setView("bookings");},[view]);
 useEffect(()=>{const scroll=document.getElementById("main-scroll");if(!scroll)return;const apply=()=>{document.documentElement.style.setProperty("--shell-scrollbar",(scroll.offsetWidth-scroll.clientWidth)+"px")};apply();const observer=new ResizeObserver(apply);observer.observe(scroll);return()=>{observer.disconnect();document.documentElement.style.removeProperty("--shell-scrollbar")}},[view]);
 function navigate(next:View){if(next==="mappe"){setFolderOpen(true);setSearchOpen(false);return;}const target=next==="customers"?(appVisible("families", staff?.capabilities??null)?"families":"campaigns"):next;setView(target);setSearchOpen(false);if(typeof window!=="undefined"){const url=new URL(window.location.href);if(target==="it"||target==="post")url.hash=target;else if(url.hash==="#it"||url.hash==="#post"||url.searchParams.get("app")==="it"||url.searchParams.get("app")==="post"){url.hash="";url.searchParams.delete("app");}window.history.replaceState(null,"",`${url.pathname}${url.search}${url.hash}`);}document.getElementById("main-scroll")?.scrollTo({top:0,behavior:"instant"});}
 function changeScenario(next:Scenario){setScenario(next);setStates(s=>({...s,weather:"pending",team:"pending"}));toast("Szenario: "+scenarios[next].label,{description:"Wetter, Auslastung und Empfehlungen wurden neu simuliert."})}
 function openCampaign(kind:Suggestion){setCampaign(kind);setReview(false);setChannel("email");setOffer(kind==="return"?"points":"coffee");setSendTime("today");setSubject(kind==="return"?"Lange nicht gespielt? Wir vermissen euch!":d.campaign);setMessage(kind==="return"?"Es ist eine Weile her! Wir würden uns freuen, euch wieder bei Masulino zu sehen. Sucht euch einen ruhigen Spieltermin aus und sammelt bei eurem nächsten Besuch doppelte Club-Punkte.":scenario==="sun"?"Lust auf einen entspannten Spielnachmittag? Morgen ab 16 Uhr ist viel Platz zum Toben. Zu eurem gebuchten Kinderticket laden wir eine Begleitperson auf einen Kaffee ein.":"Morgen regnet es? Bei uns regnet’s nur Spielideen. Kommt zwischen 9 und 12 Uhr vorbei. Zu eurem gebuchten Kinderticket laden wir eine Begleitperson auf einen Kaffee ein.")}
 function snooze(kind:Suggestion){setStates(s=>({...s,[kind]:"snoozed"}));setLogs(l=>[{title:agentTitles[kind]+" · zurückgestellt",detail:"Erinnerung für morgen, 09:00 · nur in dieser Demo"},...l]);toast("Für morgen zurückgestellt",{action:{label:"Rückgängig",onClick:()=>setStates(s=>({...s,[kind]:"pending"}))}})}
 function planCampaign(){if(!campaign)return;const kind=campaign;setStates(s=>({...s,[kind]:"planned"}));setLogs(l=>[{title:kind==="team"?"Schichtvorschlag vorgemerkt":subject,detail:(kind==="team"?"Besetzung zur Prüfung vorgemerkt":(channel==="email"?"E-Mail":"Push")+" · "+recipients+" Kontakte · "+(sendTime==="today"?"heute, 17:00":"morgen, 08:00"))+" · von Peed in der Demo freigegeben"},...l]);setCampaign(null);toast(kind==="team"?"Schichtvorschlag vorgemerkt":"Demo-Kampagne eingeplant",{description:"Es wurde nichts versendet.",action:{label:"Rückgängig",onClick:()=>{setStates(s=>({...s,[kind]:"pending"}));setLogs(l=>[{title:"Freigabe zurückgenommen",detail:agentTitles[kind]+" · wieder zur Prüfung"},...l])}}})}
 function ask(question:string){if(!question.trim()||thinking)return;setChatOpen(true);setChatInput("");setMessages(m=>[...m,{role:"user",text:question.trim()}]);setThinking(true);const q=question.toLowerCase();let answer:ChatMessage;
  if(/wetter|morgen|regen|auslast|sonn|voll/.test(q)){answer={role:"assistant",kind:"weather",text:scenario==="full"?"Morgen liegt die erwartete Auslastung bei 96 %. Ich würde keine zusätzliche Kampagne starten. Priorität haben jetzt eine passende Besetzung und die Warteliste.":"Morgen sind "+d.rain+" Regenwahrscheinlichkeit simuliert. Im empfohlenen Zeitfenster erwarten wir "+d.occupancy+" % Auslastung einschließlich spontaner Besuche. "+(scenario==="rain"?"Der Nachmittag erreicht dagegen 92 %: Die Einladung gilt deshalb nur von 9 bis 12 Uhr.":"Ab 16 Uhr ist genug Platz für eine kleine Club-Aktion.")};}
  else if(/famil|lange|fehlt|wieder|gast|gäste|kunden/.test(q)){answer={role:"assistant",kind:"return",text:"78 Familien waren seit mindestens 60 Tagen nicht mehr hier. Nach 18 fehlenden Kontaktfreigaben, 9 Kontakten mit einer kürzlichen Nachricht und 4 bevorstehenden Buchungen bleiben 47 passende Familien. Die Zielgruppen für Wetter und Wiederbesuch sind in dieser Demo überschneidungsfrei."};}
  else if(/team|schicht|samstag|personal/.test(q)){answer={role:"assistant",kind:"team",text:scenario==="full"?"Für morgen erwarten wir 96 % Auslastung. Von 9 bis 12 Uhr sollte eine weitere Person am Check-in helfen. Alex ist im Demo-Schichtplan verfügbar; die Zusage steht noch aus.":"Für Samstag sind 7 Mitarbeitende eingeplant, 8 wären laut Demo-Bedarfsplanung sinnvoll. Der Engpass liegt am Check-in von 13 bis 15 Uhr. Alex ist als verfügbar markiert; eine Zusage liegt noch nicht vor."};}
  else if(/geburt|feier|paket|buchung/.test(q)){answer={role:"assistant",kind:"bookings",text:"Heute stehen 3 Geburtstagsfeiern an: 11:30 Uhr im Dschungelraum, 14:00 Uhr im Regenbogenraum und 15:00 Uhr wieder im Dschungelraum. Das Demo-Paket enthält 3 Stunden Spielzeit, Wasser und ein Kindermenü."};}
  else if(/punkt|club|loyal|treue/.test(q)){answer={role:"assistant",kind:"club",text:"Im Demo-Club gibt es 1 Punkt je Euro Eintritt. 100 Punkte ergeben einen 5-€-Vorteil. Für Rückkehrer ist eine Aktion mit doppelten Punkten vorbereitet. Die konkrete Club-Logik ist ein Vorschlag für eure Roadmap."};}
  else if(/brief|heut|tag/.test(q)){answer={role:"assistant",kind:"briefing",text:"Dein Tag im Überblick: 86 Gäste sind im Haus, 3 Geburtstage stehen an und 6 Mitarbeitende sind im Einsatz. Für morgen hat der Wetter-Agent eine Empfehlung vorbereitet. Außerdem könnten 47 Familien eine Einladung zum Wiederkommen erhalten."};}
  else{answer={role:"assistant",kind:"unknown",text:"Dazu habe ich in dieser Demo keine verlässliche Antwort. Ich kann dir die vorbereiteten Beispiele zu Wetter, Buchungen, Familien, Club-Punkten und Schichten zeigen. Ein angebundener Wissensassistent wäre der nächste Umsetzungsschritt."};}
  window.setTimeout(()=>{setMessages(m=>[...m,answer]);setThinking(false)},650);
 }
 const recipients=campaign==="return"?(channel==="email"?47:31):scenario==="sun"?(channel==="email"?96:52):(channel==="email"?184:96);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key==="k"){e.preventDefault();setSearchOpen(v=>!v)}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[]);
 useEffect(()=>{setBrowserDate(browserLocalDate())},[]);
 useEffect(()=>{
  if(!workspaceReady||!anchorDate||view!=="bookings") return;
  let cancelled=false;
  setRangeFailed(false);
  setRangeBookings(null);
  void (async()=>{
    if(bookingPeriod==="all"){
      const list=await fetchUpcomingBookings(anchorDate);
      if(cancelled) return;
      if(!list){setRangeFailed(true);setRangeBookings([]);return;}
      setRangeBookings(list.filter((row)=>periodCovers(anchorDate, "all", row.date)));
      return;
    }
    const dates=periodDates(anchorDate, bookingPeriod);
    const lists=await Promise.all(dates.map((date)=>fetchSectionBookings("bookings", date)));
    if(cancelled) return;
    if(lists.some((list)=>!list)){setRangeFailed(true);setRangeBookings([]);return;}
    setRangeBookings(lists.flatMap((list, index)=>list!.map((row)=>({...row, date:dates[index]!}))));
  })();
  return()=>{cancelled=true};
 },[workspaceReady, anchorDate, view, bookingPeriod, bookingRevision]);
 useEffect(()=>{bottomRef.current?.scrollIntoView({behavior:"smooth"})},[messages,thinking]);
 useEffect(()=>{
  enableWorkspaceFromEnv();
  if(!isWorkspaceMode()) return;
  let cancelled=false;
  void (async()=>{
    const bootstrap=await fetchBootstrap();
    if(cancelled) return;
    if(!bootstrap){setWorkspaceFailed(true);return;}
    setVenueDate(bootstrap.localDate);
    setWorkspaceReady(true);
    const bookings=await fetchSectionBookings("bookings", bootstrap.localDate);
    if(cancelled) return;
    if(bookings){setLiveBookings(bookings);setBookingsFailed(false);}
    else setBookingsFailed(true);
    const packages=await fetchPackages();
    if(!cancelled&&packages) setLivePackages(packages);
  })();
  return()=>{cancelled=true};
 },[]);
 useEffect(()=>{
  if(!workspaceReady||!anchorDate||!canSeeBookings) return;
  setPriorDays(null);
  const dates=historyDates(anchorDate).slice(0,-1);
  let cancelled=false;
  void (async()=>{
    const lists=await Promise.all(dates.map((date)=>fetchSectionBookings("bookings", date)));
    if(cancelled) return;
    if(lists.some((list)=>list===null)){setPriorDays(null);return;}
    setPriorDays(lists.flatMap((list, index)=>list!.map((row)=>({date:dates[index]!,type:row.type}))));
  })();
  return()=>{cancelled=true};
 },[workspaceReady, anchorDate, canSeeBookings]);
 useEffect(()=>{
  if(!workspaceReady||!anchorDate||!canSeeBookings) return;
  const week=weekDates(anchorDate, occupancyWeek);
  const from=week[0];
  const to=week[6];
  if(!from||!to) return;
  let cancelled=false;
  if(!occupancyLoaded.current) setOccupancyState("loading");
  void (async()=>{
    const next=await fetchReservationSpan(from, to);
    if(cancelled) return;
    if(!next){
      if(!occupancyLoaded.current){setSpanBookings(null);setOccupancyState("failed");return;}
      toast("Die Woche ist gerade nicht erreichbar.");
      return;
    }
    occupancyLoaded.current=true;
    setSpanBookings(next);
    setOccupancyState("ready");
  })();
  return()=>{cancelled=true};
 },[workspaceReady, anchorDate, canSeeBookings, bookingRevision, occupancyWeek]);
 useEffect(()=>{
  if(!workspaceReady||!isWorkspaceMode()) return;
  let cancelled=false;
  void (async()=>{
    if(view==="bookings"||view==="today"||view==="tickets"){
      const bookings=await fetchSectionBookings("bookings");
      if(cancelled) return;
      if(bookings){setLiveBookings(bookings);setBookingsFailed(false);}
      else setBookingsFailed(true);
    }
    if(view==="reports"||view==="today"){
      const report=await fetchReports();
      if(!cancelled&&report) setLiveReport(report);
    }
    if((view==="team"||view==="today")&&(!staff||staff.capabilities.team)){
      const team=await fetchTeamLive();
      if(!cancelled) setLiveTeam(team);
    }
  })();
  return()=>{cancelled=true};
 },[view,workspaceReady,capabilityKey]);
 useEffect(()=>{
  setPinnedIds(readPinnedIds(pinKey, staff?.capabilities??null));
  setEditingPins(false);
 },[pinKey,capabilityKey]);
 useEffect(()=>{
  type ToolContext={registerTool:(tool:unknown,options:{signal:AbortSignal})=>void|Promise<void>};
  const context=(document as unknown as {modelContext?:ToolContext}).modelContext;if(!context?.registerTool)return;
  const lifecycle=new AbortController();
  const register=(tool:unknown)=>{try{Promise.resolve(context.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{})}catch{}};
  register({name:"masulino_read_demo_state",title:"Masulino-Demostand lesen",description:"Liest das aktuelle Wetterszenario und den Status der drei simulierten Agentenvorschläge. Keine Live-Daten.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:false},execute:()=>({demo:true,scenario,view,suggestions:states})});
  register({name:"masulino_set_demo_scenario",title:"Wetterszenario simulieren",description:"Ändert das sichtbare Wetterszenario und setzt die Wetter- und Teamvorschläge zur erneuten Prüfung zurück. Sendet nichts.",inputSchema:{type:"object",properties:{scenario:{type:"string",enum:["rain","sun","full"]}},required:["scenario"],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute:async(input:unknown)=>{const x=input as {scenario?:unknown};if(!x||typeof x!=="object"||Object.keys(x).some(k=>k!=="scenario")||!(["rain","sun","full"] as unknown[]).includes(x.scenario))throw new Error("Ungültiges Szenario");changeScenario(x.scenario as Scenario);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return{demo:true,scenario:x.scenario}}});
  return()=>lifecycle.abort();
 },[scenario,view,states]);
 const currentApp=apps.find(a=>a.id===view);
 const title=view==="today"?"Übersicht":view==="families"||view==="campaigns"||view==="customers"?"Kunden & Marketing":view==="mappe"?"Tagesmappe":view==="agents"?"Agenten":view==="knowledge"?"Wissen":view==="concept"?"Konzept & Quellen":currentApp?.name??"Übersicht";
 function tileMeta(app:AppTile):string{
  if(app.id==="customers"){
    if(!staff||!staff.capabilities.families||familiesFailed) return app.meta;
    if(!liveFamilies) return "…";
    return `${liveFamilies.length.toLocaleString("de-DE")} Kontakte`;
  }
  if(!staff||!liveTileIds.has(app.id)) return app.meta;
  if(app.id==="bookings"){
    if(!staff.capabilities.bookings||bookingsFailed||workspaceFailed) return "—";
    if(!liveBookings) return "…";
    return `${liveBookings.length.toLocaleString("de-DE")} heute`;
  }
  if(app.id==="mappe"){
    if(!staff.capabilities.bookings||bookingsFailed||workspaceFailed) return "—";
    if(!liveBookings) return "…";
    const count=liveBookings.length;
    return count===1?"1 Buchung heute":`${count.toLocaleString("de-DE")} Buchungen heute`;
  }
  if(app.id==="families"){
    if(!staff.capabilities.families||familiesFailed) return "—";
    if(!liveFamilies) return "…";
    return `${liveFamilies.length.toLocaleString("de-DE")} Familien`;
  }
  if(app.id==="team"){
    if(!staff.capabilities.team||liveTeam===null) return "—";
    if(liveTeam===undefined||!venueDate) return "…";
    return `${onDutyCount(liveTeam, venueDate).toLocaleString("de-DE")} im Einsatz`;
  }
  if(!staff.capabilities.reports||workspaceFailed||(workspaceReady&&!venueDate)) return "—";
  if(!venueDate) return "…";
  return monthLabel(venueDate);
 }
 function startPinEdit(){setPinDraft(pinnedIds);setEditingPins(true);}
 function cancelPinEdit(){setEditingPins(false);setPinDraft(pinnedIds);}
 function savePinEdit(){
  const allowed=new Set(orderedAppIds(staff?.capabilities??null));
  const next=pinDraft.filter((id)=>allowed.has(id));
  setPinnedIds(next);
  window.localStorage.setItem(pinStorageKey(pinKey), JSON.stringify(next));
  setEditingPins(false);
 }
 const iconButton=(Icon:LucideIcon,label:string,action:()=>void)=><JellyButton variant="icon" aria-label={label} onClick={action}><Icon size={16} strokeWidth={1.8}/></JellyButton>;
 function AgentCard({kind,compact=false}:{kind:Suggestion;compact?:boolean}){const state=states[kind];return <article className={"agent-card "+(compact?"compact ":"")+kind}>
   <div className="agent-eyebrow"><span className={"agent-glyph "+(kind==="weather"?"blue":kind==="return"?"violet":"amber")}>{kind==="weather"?<CloudRain size={16}/>:kind==="return"?<Heart size={16}/>:<Users size={16}/>}</span><span>{kind==="weather"?"Wetter-Agent":kind==="return"?"Familien-Agent":"Betriebs-Agent"}</span><span className="agent-time">09:{kind==="weather"?"40":kind==="return"?"32":"15"}</span></div>
   <h3>{agentTitles[kind]}</h3><p>{kind==="weather"?d.agentCopy:kind==="return"?"47 Familien waren länger nicht hier. Ein persönlicher Willkommensgruß liegt bereit.":scenario==="full"?"Voller Vormittag: Besetzung und Einlass gemeinsam prüfen.":"Eine zusätzliche Person am Check-in könnte die Stoßzeit von 13–15 Uhr entlasten."}</p>
   <div className="agent-bottom"><span className={"agent-benefit "+(kind==="team"?"muted":"")}>{kind==="weather"?(scenario==="full"?"Kapazität vor Kampagnen":"+"+d.opportunity+" Besuche* "):kind==="return"?"60+ Tage ohne Besuch":"1 Schichtlücke"}</span>{state!=="pending"?<Pill tone="green">{state==="planned"?"Vorgemerkt":"Morgen erinnern"}</Pill>:null}</div>
   {state==="pending"?<div className="agent-actions"><JellyButton variant={kind==="weather"?"dark":"soft"} onClick={()=>kind==="weather"&&scenario==="full"?ask("Wie wird morgen?"):openCampaign(kind)}>{kind==="weather"&&scenario==="full"?"Kapazität prüfen":kind==="team"?"Schicht prüfen":"Vorschlag ansehen"}</JellyButton><JellyButton variant="icon" aria-label={(kind==="return"?"Familien":kind==="team"?"Betriebs":"Wetter")+"-Vorschlag zurückstellen"} onClick={()=>snooze(kind)}><Clock3 size={16} strokeWidth={1.8}/></JellyButton></div>:<JellyButton variant="soft" onClick={()=>setStates(s=>({...s,[kind]:"pending"}))}>Erneut prüfen</JellyButton>}
  </article>}
 const grantedIds=orderedAppIds(staff?.capabilities??null);
 const pinSelection=(editingPins?pinDraft:pinnedIds).filter((id)=>grantedIds.includes(id));
 function PinnedApps(){
  const shown=pinSelection.map((id)=>apps.find((app)=>app.id===id)).filter((app):app is AppTile=>Boolean(app));
  const unpinned=grantedIds.filter((id)=>!pinSelection.includes(id)).map((id)=>apps.find((app)=>app.id===id)).filter((app):app is AppTile=>Boolean(app));
  if(shown.length===0&&!editingPins) return <div className="empty-state surface"><h3>Keine Apps festgehalten.</h3><p>Über den Stift nimmst du Apps in diese Übersicht.</p></div>;
  return <>
    <div className="apps-grid">{shown.map((app)=>editingPins?<div key={app.id} className="app-card editing"><JellyButton variant="soft" className="pin-remove" aria-label={app.name+" entfernen"} onClick={()=>setPinDraft((ids)=>ids.filter((id)=>id!==app.id))}><X size={16} strokeWidth={1.8}/></JellyButton><IconTile icon={app.icon} color={app.color}/><div><strong>{app.name}</strong><span>{tileMeta(app)}</span></div></div>:<button key={app.id} type="button" className="app-card" onClick={()=>navigate(app.id)}><IconTile icon={app.icon} color={app.color}/><div><strong>{app.name}</strong><span>{tileMeta(app)}</span></div></button>)}</div>
    {editingPins&&<div className="pin-catalog"><p>Weitere Apps</p>{unpinned.length===0?<p>Alle freigegebenen Apps sind festgehalten.</p>:unpinned.map((app)=><JellyButton key={app.id} variant="soft" onClick={()=>setPinDraft((ids)=>ids.includes(app.id)?ids:[...ids,app.id])}><app.icon size={16} strokeWidth={1.8}/>{app.name}<Plus size={16} strokeWidth={1.8}/></JellyButton>)}</div>}
  </>;
 }
 function BookingRows({items,showDate=false}:{items:Array<{id:string;time:string;name:string;detail:string;type:string;color:string;date?:string}>;showDate?:boolean}){return <div className="booking-list">{items.length===0?<div className="empty-state"><Search size={26}/><h3>Keine Buchung</h3><p>In diesem Zeitraum steht hier nichts an.</p></div>:items.map(r=>{const marked=checkedIn.includes(r.id);return <div className="booking-row" key={r.id}><time>{showDate&&r.date?formatDayLabel(r.date)+" · "+r.time:r.time}</time><IconTile icon={r.type==="Geburtstag"?Cake:Users} color={r.color} small/><button className="booking-name" onClick={()=>setDetailBooking(r.id)}><strong>{r.name}</strong><span>{r.detail}</span></button><JellyButton variant={marked?"dark":"soft"} className="checkin" aria-pressed={marked} onClick={()=>{setCheckedIn(c=>c.includes(r.id)?c.filter(id=>id!==r.id):[...c,r.id]);toast(marked?"Markierung entfernt":"Nur in dieser Ansicht markiert. Der Check-in wird nicht gespeichert.")}}>{marked?<><Check size={14} strokeWidth={1.8}/>Check-in aufheben</>:"Check-in"}</JellyButton></div>})}</div>}
 function BookingTable({short=false}:{short?:boolean}){if(bookingsLoading)return <div className="empty-state" aria-live="polite"><h3>Buchungen werden geladen.</h3></div>;const items=allBookings.slice(0,short?3:50);return <BookingRows items={items}/>}
 const customerCaps=staff?.capabilities??null;
 const customerArea=[
  ...(!staff||appVisible("families", customerCaps)?[{value:"families" as const,label:"Kundenhistorie"}]:[]),
  ...(!staff||appVisible("campaigns", customerCaps)?[{value:"campaigns" as const,label:"Aktionen"}]:[]),
 ];
 const customerAreaSelect=(view==="families"||view==="campaigns")&&(!staff||viewVisible(view, staff.capabilities))&&customerArea.length>1
  ? <GlideSelect options={customerArea} value={view==="campaigns"?"campaigns":"families"} onChange={(next)=>{if(next==="families"||next==="campaigns") navigate(next);}} showTags={false} variant="button" size="md" ariaLabel="Kunden und Marketing" align="right"/>
  : null;
 function appContent(){
  if(staff&&!viewVisible(view, staff.capabilities))return <div className="empty-state surface"><ShieldCheck size={28}/><h3>Kein Zugriff.</h3><p>{staff.roleLabel} darf diesen Bereich nicht öffnen.</p></div>;
  if(view==="bookings"){
    const dates=anchorDate&&bookingPeriod!=="all"?periodDates(anchorDate, bookingPeriod):[];
    const fixtureRows=fixtureBookings.map((row)=>({...row, date:anchorDate??"", tables:[] as string[], status:"confirmed"}));
    const source=liveMode?(rangeBookings??[]):fixtureRows;
    const ranged=source.filter((row)=>row.status!=="cancelled"&&!hiddenBookings.includes(row.id)&&(bookingPeriod==="all"?Boolean(anchorDate&&periodCovers(anchorDate, "all", row.date)):dates.includes(row.date)));
    const bookingDates=bookingPeriod==="all"?[...new Set(ranged.map((row)=>row.date))].sort():dates;
    const floorDates=bookingDates.length>0?bookingDates:(anchorDate?[anchorDate]:[]);
    const listed=ranged.filter((row)=>bookingKind==="all"||(bookingKind==="geburtstag"?row.type==="Geburtstag":row.type!=="Geburtstag"));
    const loadingRange=liveMode&&rangeBookings===null;
    const canRemove=canRemoveBooking;
    async function removeBooking(row: ScheduleRow){
      return removeReservation(row.id, row.version, row.name, row.time);
    }
    function toggleCheckIn(id: string){
      markCheckIn(id);
    }
    const defaultDay=anchorDate&&floorDates.includes(anchorDate)?anchorDate:(floorDates[0]??"");
    const occupancyBlock=liveMode&&occupancyState==="loading"
      ? <Block className="booking-occupancy" title="Tischauslastung"><div className="empty-state" aria-live="polite"><h3>Die Buchungen werden geladen.</h3></div></Block>
      : liveMode&&occupancyState==="failed"
      ? <Block className="booking-occupancy" title="Tischauslastung"><div className="empty-state"><h3 role="alert">Die Buchungen sind gerade nicht erreichbar.</h3><p>Es wurde nichts neu berechnet.</p></div></Block>
      : anchorDate
      ? <OccupancyPanel className="booking-occupancy" rows={occupancyRows} anchorDate={anchorDate} weekOffset={occupancyWeek} onWeekOffset={setOccupancyWeek}/>
      : null;
    const bookingTools = <BookingKindFilter value={bookingKind} onChange={setBookingKind} />;
    const createBookingAction = (!staff||staff.capabilities.createBooking)
      ? <ActionButton action="add" variant="dark" label="Buchung anlegen" onClick={()=>setNewBooking(true)} />
      : null;
    return <>
      {rangeFailed&&<div className="callout amber"><Info size={22}/><div><strong>Buchungen nicht geladen</strong><p>Der Zeitraum ist gerade nicht erreichbar.</p></div></div>}
      <div className="booking-groups">
        <BookingRequests enabled={liveMode} anchorDate={anchorDate} period={bookingPeriod} canAccept={!staff || staff.capabilities.createBooking} canDecide={!staff || staff.capabilities.createBooking} onChanged={() => setBookingRevision((value) => value + 1)} />
        {loadingRange
          ? <Block title="Buchungen" actions={createBookingAction} controls={bookingTools}><div className="empty-state"><h3>Buchungen werden geladen.</h3></div></Block>
          : <BookingSchedule title="Buchungen" rows={listed.map((row)=>scheduleFrom(row, checkedIn.includes(row.id)))} canRemove={canRemove} actions={createBookingAction} tools={bookingTools} onOpen={setDetailBooking} onCheckIn={toggleCheckIn} onRemove={removeBooking}/>}
      </div>
      {occupancyBlock}
      {!loadingRange&&defaultDay&&<TableFloor dates={floorDates} defaultDay={defaultDay} bookings={ranged}/>}
      <div className="info-inline"><Info size={17}/>{liveMode?"Buchungen aus dem Buchungsservice für den gewählten Zeitraum. Check-in bleibt lokal.":"Alle gezeigten Personen und Buchungen sind fiktiv."}</div>
    </>;
  }
  if(view==="families"&&liveMode&&!liveFamilies)return <section className="surface"><div className="empty-state"><Users size={26}/><h3>Keine Familien aus dem Betrieb</h3><p>Diese Anmeldung hat hier keine Kontaktliste.</p></div></section>;if(view==="families"){const familyRows=liveFamilies?liveFamilies.map(f=>({n:f.name,t:f.lastVisit,p:f.points,s:f.consent,l:f.longAbsent})) : [{n:"Familie Keller",t:"vor 74 Tagen",p:86,s:true,l:true},{n:"Familie Sommer",t:"vor 63 Tagen",p:142,s:true,l:true},{n:"Familie Braun",t:"vor 3 Tagen",p:54,s:true,l:false},{n:"Familie Richter",t:"vor 92 Tagen",p:28,s:false,l:true}];
  return <><div className="family-summary"><div><span className="eyebrow">MASULINO CLUB</span><h2>Eine Verbindung, die bleibt.</h2><p>Besuche, Lieblingsmomente und ein guter Grund, wiederzukommen.</p>{liveFamilies?<p>Kontakte mit Marketing-Freigabe stehen in der Tabelle. Ein Versand ist nicht angebunden.</p>:(!staff||staff.capabilities.campaigns)&&<JellyButton variant="dark" onClick={()=>openCampaign("return")}>{(liveAudienceCount??47)+" Familien wieder einladen"}</JellyButton>}</div><span className="big-number">{liveFamilies?String(liveFamilies.length):"1.248"}<small>{liveFamilies?"Kontakte am Standort":"Familien im Demo-Club"}</small></span></div><JellyRadio ariaLabel="Familienansicht" items={[{value:"all",label:"Alle Familien"},{value:"return",label:"Länger nicht da"}]} value={familyFilter} onChange={setFamilyFilter}/><div className="section-head"><h2>Familien</h2><span className="pill">{familyRows.filter(f=>familyFilter==="all"||f.l).length.toLocaleString("de-DE")}</span></div><section className="surface table-surface"><DataTable rows={familyRows.filter(f=>familyFilter==="all"||f.l)} columns={familyColumns} rowKey={(row)=>row.n} initialSort={{id:"name", direction:"asc"}} empty={<div className="empty-state"><h3>Keine Familie in dieser Ansicht</h3><p>Ein anderer Filter oder ein späterer Besuchsnachweis füllt die Tabelle.</p></div>}/></section><p className="fine-print">{liveFamilies?"Kontakte und Consent aus dem Domain-Service. Letzter Besuch bleibt leer, bis Besuchsnachweise angebunden sind.":"Auszug aus fiktiven Kundendaten. Nur Kontakte mit passender Freigabe werden für Kampagnen berücksichtigt."}</p></>;}
  if(view==="team")return <PersonalWorkspace/>;
  if(view==="reports") return <PosDashboard/>;
  if(view==="it") return <ItWorkspace/>;
  if(view==="post") return <PostApp/>;
  if(view==="accounts") return <ItUsers/>;
  if(view==="betrieb") return <section className="surface"><div className="empty-state"><ClipboardList size={26} strokeWidth={1.8}/><h3>Noch keine Checklisten</h3><p>Aufgaben und Instandhaltung sind in diesem Arbeitsplatz nicht angebunden. Es wird nichts angelegt oder abgeschlossen.</p></div></section>;
  if(view==="campaigns")return <><div className="two-cards"><AgentCard kind="weather"/><AgentCard kind="return"/></div><section className="surface"><div className="section-head"><h2>Aktivität</h2><History size={18}/></div>{logs.length?logs.map((l,i)=><div className="log-row" key={i}><CircleCheck size={19}/><div><strong>{l.title}</strong><p>{l.detail}</p></div></div>):<div className="empty-state"><Mail size={30}/><h3>Noch keine Kampagne eingeplant</h3><p>Öffne einen Vorschlag und prüfe Zielgruppe, Nachricht und Versandzeit.</p></div>}</section></>;
  if(view==="tickets")return <div className="pos-grid"><Block title="Eintritt" note="Demo-Kasse. Es wird kein Geld abgebucht."><div className="ticket-card"><IconTile icon={Ticket}/><div><h3>Kinderticket</h3><p>Tageseintritt · Demo-Preis</p></div><strong>12,00 €</strong><JellyButton variant="soft" onClick={()=>setCart(c=>c+1)} aria-label="Kinderticket hinzufügen"><Plus size={16} strokeWidth={1.8}/></JellyButton></div><BookingTable short/></Block><Block title="Warenkorb" windowClassName="cart"><p>{cart} × Kinderticket</p><strong className="cart-total">{(cart*12).toFixed(2).replace(".",",")} €</strong><JellyButton className="full-width" variant="dark" disabled={cart===0} onClick={()=>{setSale(s=>s+cart*12);setCart(0);toast("Demo-Zahlung abgeschlossen",{description:"Es wurde kein Geld abgebucht."})}}><CreditCard size={16} strokeWidth={1.8}/>Demo-Zahlung</JellyButton><JellyButton className="full-width" variant="soft" onClick={()=>setCart(0)}>Leeren</JellyButton>{sale>0&&<Pill tone="green">Heute simuliert: {sale} €</Pill>}</Block></div>;
  if(view==="bistro")return <Block title="Bestände" note="Beispieldaten. Bedarfsplanung und Einkauf sind nicht angebunden."><Table><TableHeader><TableRow><TableHead>Artikel</TableHead><TableHead>Bestand</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>{[{n:"Kaffeebohnen",v:"6,2 kg",s:"Gut versorgt"},{n:"Apfelsaft",v:"28 Flaschen",s:"Gut versorgt"},{n:"Pommes",v:"4,5 kg",s:"Nachbestellen"}].map(x=><TableRow key={x.n}><TableCell>{x.n}</TableCell><TableCell>{x.v}</TableCell><TableCell><Pill tone={x.s==="Nachbestellen"?"amber":"green"}>{x.s}</Pill></TableCell></TableRow>)}</TableBody></Table><div className="callout amber"><Coffee size={22}/><div><strong>Vorrat für den Regentag prüfen</strong><p>Besuchsprognosen könnten künftig auch den Bistrobedarf vorbereiten.</p></div><JellyButton variant="soft" onClick={()=>{setReminder(!reminder);toast(reminder?"Demo-Erinnerung entfernt":"Erinnerung in dieser Demo vorgemerkt")}}>{reminder?"Vorgemerkt":"Erinnerung vormerken"}</JellyButton></div></Block>;
  return null
 }
 function Stat({icon:Icon,label,value,note,warning=false}:{icon:LucideIcon;label:string;value:string;note:string;warning?:boolean}){return <div className="stat"><div className="stat-label"><Icon size={16}/>{label}</div><div className="stat-value">{value}</div><div className={"stat-note "+(warning?"warning":"")}>{note}</div></div>}

 return <SidebarProvider style={{"--sidebar-width":"var(--sidebar-panel)","--sidebar-width-icon":"var(--sidebar-icon)"} as CSSProperties}><Navigation view={view} onNavigate={navigate} staff={staff}/><div className="main-shell"><header className={view==="team"||view==="reports"||view==="it"||view==="post"||customerAreaSelect?"topbar has-area-nav"+(customerAreaSelect?" has-customer-nav":""):"topbar"}><div className="breadcrumb"><MobileNavTrigger/><h1 className="topbar-title">{title}<span className="orange-text">.</span></h1></div><div className="header-actions">{view==="team"?<div id="personal-area-slot" className="personal-area-slot"/>:null}{view==="reports"?<div id="report-area-slot" className="report-area-slot"/>:null}{view==="it"?<div id="it-area-slot" className="it-area-slot"/>:null}{view==="post"?<div id="post-area-slot" className="it-area-slot"/>:null}{view==="bookings"&&(!staff||viewVisible(view, staff.capabilities))&&<PeriodToggle value={bookingPeriod} onChange={setBookingPeriod} label="Zeitraum" align="right" />}{view==="bookings"&&(!staff||viewVisible(view, staff.capabilities))&&<ActionButton action="folder" variant="soft" onClick={()=>navigate("mappe")} />}{customerAreaSelect}{iconButton(Search,"Suchen",()=>setSearchOpen(true))}</div></header>
 <div className="main-scroll" id="main-scroll"><main className="main-content" id="main-content">
 {view==="today"?<>
  <div className="dashboard-header">
  <section className="welcome"><div><div className="eyebrow">{staff?.dateLabel||"DIENSTAG, 29. SEPTEMBER 2026"}</div><h1>Guten Morgen, {staff?.firstName??"Peed"}<span className="orange-text">.</span></h1></div></section>
  {staff && !staff.capabilities.bookings && !staff.capabilities.reports && !staff.capabilities.it && <div className="callout blue"><Users size={22}/><div><strong>Dein Arbeitsbereich</strong><p>Schichten und eigene Zeiten. Buchungen, Auswertungen und Kampagnen sind für diese Rolle nicht freigegeben.</p></div></div>}
  <section className="kpi-row" aria-label="Tageskennzahlen">
    <KpiCard label="Buchungen heute" value={canSeeBookings?(workspaceFailed||bookingsFailed?"—":bookingsLoading?"…":dashboardBookings.length):"—"} delta={bookingSeries?deltaAgainstPrevious(bookingSeries):undefined} deltaLabel={canSeeBookings?(workspaceFailed||bookingsFailed?"Die Buchungen sind gerade nicht erreichbar.":bookingsLoading?"Buchungen werden geladen.":historyCaption(bookingSeries,"booking")):"Für diese Rolle nicht freigegeben."} trend={bookingSeries}/>
    <KpiCard label="Geburtstage heute" value={canSeeBookings?(workspaceFailed||bookingsFailed?"—":bookingsLoading?"…":dashboardBirthdays):"—"} delta={birthdaySeries?deltaAgainstPrevious(birthdaySeries):undefined} deltaLabel={canSeeBookings?(workspaceFailed||bookingsFailed?"Die Buchungen sind gerade nicht erreichbar.":bookingsLoading?"Buchungen werden geladen.":historyCaption(birthdaySeries,"birthday")):"Für diese Rolle nicht freigegeben."} trend={birthdaySeries}/>
    <KpiCard label="Gebuchter Wert" value={liveReport?liveReport.bookedValueMinor/100:"—"} format={liveReport?"currency":"number"} currency={liveReport?.currency??"EUR"} deltaLabel={liveReport?"Zugesagter Betrag dieses Monats. Keine eingegangene Zahlung.":"Platzhalter"}/>
    <KpiCard label="Gäste im Haus" value="—" deltaLabel="Platzhalter · Check-in nicht angebunden."/>
  </section>
  </div>
  <div className="dashboard-grid"><div className="dashboard-primary">
    {false && <section className={"weather-card "+scenario}><div className="weather-topline"><span><CloudRain size={17}/>WETTER TRIFFT SPIELRAUM</span><Choice label="Wetterszenario" value={scenario} onChange={v=>changeScenario(v as Scenario)} items={[{value:"rain",label:"Szenario: Regen"},{value:"sun",label:"Szenario: Sonne"},{value:"full",label:"Szenario: Volles Haus"}]}/></div><div className="weather-main"><div><h2>{d.title.split("\n").map((line,i)=><span key={i}>{line}</span>)}</h2><p>{d.description}</p><button className="button weather-button" onClick={()=>scenario==="full"?ask("Wie wird morgen?"):openCampaign("weather")}>{scenario==="full"?"Besetzung prüfen":"Kampagne prüfen"}</button></div><div className="weather-visual"><d.icon size={63} strokeWidth={1.25}/><strong>{d.temperature}</strong><span>Morgen · {d.rain} Regen</span></div></div><div className="forecast-strip">{["Heute","Morgen","Do","Fr"].map((day,i)=>{const WeatherIcon=scenario==="sun"?Sun:[CloudSun,CloudRain,Cloud,CloudSun][i];return <div key={day} className={i===1?"tomorrow":""}><span>{day}</span><WeatherIcon size={20}/><strong>{d.forecast[i]}°</strong></div>})}<div className="forecast-insight"><span>{scenario==="full"?"Erwartete Auslastung":"Auslastung im Aktionsfenster"}</span><strong>{d.occupancy} % <span>{scenario==="full"?"keine Aktion": "Platz für mehr"}</span></strong></div></div></section>}
    <section className="apps-section"><div className="section-head"><h2>Deine Apps</h2><div className="pin-actions">{editingPins?<><JellyButton variant="soft" onClick={cancelPinEdit}>Abbrechen</JellyButton><JellyButton onClick={savePinEdit}>Fertig</JellyButton></>:<JellyButton variant="icon" aria-label="Fixierte Apps bearbeiten" aria-pressed="false" onClick={startPinEdit}><Pencil size={18} strokeWidth={1.8}/></JellyButton>}</div></div><PinnedApps/></section>
  </div>{false && <aside className="agent-column"><div className="section-head agent-heading"><h2><Sparkles size={19}/>Für dich vorausgedacht</h2><span className="count-bubble">{pending}</span></div><div className="agent-card-stack">{(Object.keys(states) as Suggestion[]).filter(k=>enabled[k]&&states[k]==="pending").map(k=><AgentCard key={k} kind={k} compact/>)}{pending===0&&<div className="empty-state surface"><CircleCheck size={28}/><h3>Alles im Blick.</h3><p>Alle Hinweise sind bearbeitet oder pausiert.</p><button className="text-button" onClick={()=>navigate("agents")}>Aktivität ansehen</button></div>}</div><div className="assistant-card"><span className="masu-symbol"><Sparkles size={24}/></span><div><h3>Frag einfach Masu.</h3><p>Dein Wissen. Deine Apps.<br/>Eine Antwort entfernt.</p></div><button className="assistant-input" onClick={()=>setChatOpen(true)}><span>Was möchtest du wissen?</span><Plus size={19}/></button></div><p className="side-footnote">* Illustratives Potenzial, keine Zusage.<br/>Alle Daten und Agenten sind simuliert.</p></aside>}</div>
 </>:<>{view==="agents"&&!staff&&<div className="section-head end"><JellyButton variant="soft" type="button" onClick={()=>setRulesOpen(true)}><Settings2 size={16} strokeWidth={1.8}/>Agentenregeln</JellyButton></div>}
 {false?<><div className="agent-summary"><div><span className="tiny-label">ZULETZT SIMULIERT</span><strong>Heute, 09:40</strong></div><div><span className="tiny-label">DEINE FREIGABE</span><strong>Immer vor einer Aktion</strong></div><div><span className="tiny-label">AKTIVE AGENTEN</span><strong>{Object.values(enabled).filter(Boolean).length} von 3</strong></div></div><Tabs value={agentFilter} onValueChange={setAgentFilter}><TabsList><TabsTrigger value="pending">Zur Prüfung · {pending}</TabsTrigger><TabsTrigger value="history">Aktivität</TabsTrigger><TabsTrigger value="all">Alle Agenten</TabsTrigger></TabsList><TabsContent value="pending"><div className="agents-grid">{(Object.keys(states) as Suggestion[]).filter(k=>states[k]==="pending"&&enabled[k]).map(k=><AgentCard key={k} kind={k}/>)}{pending===0&&<div className="empty-state surface"><CheckCheck size={30}/><h3>Alles erledigt.</h3><p>Unter Aktivität findest du deine Entscheidungen.</p></div>}</div></TabsContent><TabsContent value="history"><section className="surface">{logs.length?logs.map((l,i)=><div className="log-row" key={i}><History size={18}/><div><strong>{l.title}</strong><p>{l.detail}</p></div></div>):<div className="empty-state"><History size={28}/><h3>Noch keine Entscheidungen</h3><p>Hier erscheint, was du freigibst oder zurückstellst.</p></div>}</section><div className="agents-grid">{(Object.keys(states) as Suggestion[]).filter(k=>states[k]!=="pending").map(k=><AgentCard key={k} kind={k}/>)}</div></TabsContent><TabsContent value="all"><div className="agents-grid">{(Object.keys(states) as Suggestion[]).map(k=><div key={k}><div className="agent-toggle"><span>{enabled[k]?"Hinweise aktiv":"Hinweise pausiert"}</span><Switch checked={enabled[k]} onCheckedChange={v=>setEnabled(e=>({...e,[k]:v}))} aria-label={(k==="weather"?"Wetter":k==="return"?"Familien":"Betrieb")+"-Hinweise aktiv"}/></div><AgentCard kind={k}/></div>)}</div></TabsContent></Tabs></>:false?<><button className="knowledge-search" onClick={()=>setSearchOpen(true)}><Search size={22}/><span>Wissen, Regeln und Abläufe finden …</span><kbd>⌘ K</kbd></button><div className="knowledge-grid">{knowledge.map((a,i)=><button className="surface knowledge-card" key={a.title} onClick={()=>setSelectedArticle(i)}><IconTile icon={a.icon} color={["violet","pink","blue","green"][i]}/><h2>{a.title}</h2><p>{a.text}</p><span className="text-button">Wissenskarte öffnen</span></button>)}</div><div className="info-inline"><BookOpen size={17}/>Beispielwissen für diesen Prototyp; eure echten Betriebsregeln werden später angebunden.</div></>:false?<Concept/>:appContent()}
 </>}
 </main></div></div>

 <Dialog open={folderOpen} onOpenChange={setFolderOpen}><DialogContent className="tagesmappe-dialog" showCloseButton={false}><div className="tagesmappe-dialog-head"><DialogTitle>Tagesmappe</DialogTitle><DialogClose asChild><JellyButton variant="icon" aria-label="Schließen"><X size={16} strokeWidth={1.8} aria-hidden="true"/></JellyButton></DialogClose></div><DialogDescription className="sr-only">Vorschau der Seiten aus den Buchungen. Der PDF-Download enthält die Seiten für den Ausdruck oder den Versand.</DialogDescription><div className="tagesmappe-dialog-body"><TagesmappeApp live={workspaceReady} anchorDate={anchorDate}/></div></DialogContent></Dialog>

 <Dialog open={searchOpen} onOpenChange={setSearchOpen}><DialogContent className="search-dialog" showCloseButton={false}><DialogTitle className="sr-only">Masulino durchsuchen</DialogTitle><DialogDescription className="sr-only">Apps, Buchungen und Wissenskarten finden.</DialogDescription><Command><CommandInput value={query} onValueChange={setQuery} placeholder="Was möchtest du finden?"/><CommandList><CommandEmpty><p>Keine direkten Treffer.</p>{!staff&&<JellyButton variant="soft" onClick={()=>{setSearchOpen(false);ask(query)}}>Masu dazu fragen</JellyButton>}</CommandEmpty><CommandGroup heading="Apps">{apps.filter(a=>appVisible(a.id, staff?.capabilities??null)).map(a=><CommandItem key={a.id} value={a.name+" "+a.description} onSelect={()=>navigate(a.id)}><a.icon size={18}/><span>{a.name}</span><span className="command-meta">App öffnen</span></CommandItem>)}{appVisible("bookings", staff?.capabilities??null)&&<CommandItem value="Tagesmappe Seiten für den Ausdruck" onSelect={()=>navigate("mappe")}><FolderOpen size={18}/><span>Tagesmappe</span><span className="command-meta">Aus Buchungen</span></CommandItem>}</CommandGroup><CommandGroup heading="Buchungen">{allBookings.map(b=><CommandItem key={b.id} value={b.name+" "+b.id} onSelect={()=>{setSearchOpen(false);setDetailBooking(b.id)}}><CalendarDays size={18}/>{b.name}<span className="command-meta">{b.time}</span></CommandItem>)}</CommandGroup><CommandGroup heading="Wissen">{knowledge.map((a,i)=><CommandItem key={a.title} value={a.title+" "+a.text} onSelect={()=>{setSearchOpen(false);setSelectedArticle(i)}}><BookOpen size={18}/>{a.title}</CommandItem>)}</CommandGroup></CommandList><div className="command-footer"><span>Mit ↑ ↓ wählen · Enter zum Öffnen</span><kbd>esc</kbd></div></Command></DialogContent></Dialog>

 <Sheet open={chatOpen} onOpenChange={setChatOpen}><SheetContent className="chat-sheet" showCloseButton={false}><header className="chat-header"><span className="masu-symbol"><Sparkles size={23}/></span><div><SheetTitle>Masu</SheetTitle><SheetDescription>Dein Assistent im Spielraum</SheetDescription></div><SheetClose asChild><JellyButton variant="icon" aria-label="Assistent schließen"><X size={16} strokeWidth={1.8} aria-hidden="true"/></JellyButton></SheetClose></header><div className="chat-demo-note"><Info size={14}/>Demo-Assistent · vorbereitete Antworten</div><div className="chat-messages">{messages.length===0?<div className="chat-welcome"><span className="chat-orbit"><Sparkles size={35}/></span><h2>Was machen wir<br/>heute möglich?</h2><p>Ich helfe dir, den Überblick zu behalten und den nächsten Schritt zu finden.</p><div className="chat-prompts">{["Wie wird morgen?","Welche Familien fehlen uns?","Was steht heute an?","Wie funktionieren Club-Punkte?"].map(q=><button key={q} onClick={()=>ask(q)}>{q}<Plus size={16}/></button>)}</div></div>:messages.map((m,i)=><div className={"chat-message "+m.role} key={i}>{m.role==="assistant"&&<div className="message-label"><Sparkles size={14}/>MASU</div>}<p>{m.text}</p>{m.kind&&m.kind!=="unknown"&&<div className="answer-card"><div className="answer-card-top">{m.kind==="weather"?<><d.icon size={21}/><strong>{d.temperature} · {d.occupancy} % Auslastung</strong></>:m.kind==="return"?<><Users size={21}/><strong>47 passende Familien</strong></>:m.kind==="team"?<><Users size={21}/><strong>{scenario==="full"?"Morgen · Check-in 09–12 Uhr":"Samstag · Check-in 13–15 Uhr"}</strong></>:m.kind==="bookings"?<><Cake size={21}/><strong>3 Geburtstage heute</strong></>:m.kind==="club"?<><Heart size={21}/><strong>100 Punkte = 5 € Vorteil</strong></>:<><CalendarCheck size={21}/><strong>Dein Tagesüberblick</strong></>}</div><span className="source-caption">Quelle: {m.kind==="weather"?"Demo-Wetter + Besuchsprognose · 09:40":m.kind==="return"?"Demo-CRM · Segment Wiederbesuch":m.kind==="team"?(scenario==="full"?"Demo-Schichtplan · Mittwoch":"Demo-Schichtplan · Samstag"):m.kind==="club"?"Wissenskarte: Club & Treuepunkte":"Demo-Buchungen · 29.09.2026"}</span><JellyButton variant="soft" onClick={()=>{setChatOpen(false);if(m.kind==="weather"){scenario==="full"?navigate("team"):openCampaign("weather")}else if(m.kind==="return")openCampaign("return");else if(m.kind==="team")openCampaign("team");else if(m.kind==="club")navigate("families");else navigate("bookings")}}>{m.kind==="weather"&&scenario!=="full"||m.kind==="return"?"Vorschlag gemeinsam prüfen":"Details öffnen"}</JellyButton></div>}</div>)}{thinking&&<div className="thinking"><span/><span/><span/>Masu schaut nach …</div>}<div ref={bottomRef}/></div><form className="chat-composer" onSubmit={e=>{e.preventDefault();ask(chatInput)}}><label className="sr-only" htmlFor="chat-question">Deine Frage</label><textarea id="chat-question" value={chatInput} onChange={e=>setChatInput(e.target.value)} placeholder="Frag Masu …" onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();ask(chatInput)}}}/><button className="send-button" disabled={!chatInput.trim()||thinking} aria-label="Frage senden"><Send size={19}/></button></form><div className="chat-footnote">Demo-Antworten sind keine Live-Auskunft.</div></SheetContent></Sheet>

 <Dialog open={campaign!==null} onOpenChange={v=>{if(!v)setCampaign(null)}}><DialogContent className={"campaign-dialog "+(campaign==="team"?"team-dialog":"")} showCloseButton={false}><CloseDialog/><div className="campaign-header"><div className="agent-eyebrow"><Sparkles size={16}/>{campaign==="weather"?"WETTER-AGENT":campaign==="return"?"FAMILIEN-AGENT":"BETRIEBS-AGENT"}<Pill tone={review?"green":"orange"}>{review?"Bereit zur Entscheidung":"Zur Prüfung"}</Pill></div><DialogTitle>{campaign==="team"?"Eine helfende Hand am Check-in.":campaign==="return"?"Aus lange nicht da wird schön, dass ihr da seid.":d.campaign}</DialogTitle><DialogDescription>{campaign==="team"?"Schichtvorschlag · "+(scenario==="full"?"Mittwoch, 30. September":"Samstag, 3. Oktober"):"Kampagnenentwurf · "+(campaign==="return"?"Wiederbesuch innerhalb von 14 Tagen":scenario==="sun"?"Mittwoch, 30. September · 16–18 Uhr":"Mittwoch, 30. September · 09–12 Uhr")}</DialogDescription></div>
 {campaign==="team"?<><div className="team-proposal"><div className="callout amber"><Users size={24}/><div><strong>{scenario==="full"?"96 % erwartete Auslastung":"7 von 8 benötigten Personen eingeplant"}</strong><p>Eine weitere Person für den Einlass wird vorgeschlagen.</p></div></div><div className="proposed-person"><span className="avatar blue">A</span><div><h3>Alex</h3><p>Check-in · {scenario==="full"?"09:00–12:00":"13:00–15:00"}</p><small>Als verfügbar markiert · Zusage steht noch aus</small></div><Pill tone="blue">Vorschlag</Pill></div><p className="fine-print">Vormerken legt nur einen Prüfeintrag in dieser Demo an. Es wird keine Nachricht verschickt und keine reale Schicht geändert.</p></div><div className="campaign-footer"><JellyButton variant="soft" onClick={()=>{snooze("team");setCampaign(null)}}>Morgen erinnern</JellyButton><JellyButton variant="dark" onClick={planCampaign}>In der Demo vormerken</JellyButton></div></>:<>
 <div className="campaign-body"><div className="campaign-editor">{!review?<><div className="evidence-box"><strong><CircleHelp size={16}/>Warum dieser Vorschlag?</strong><p>{campaign==="return"?"78 Familien seit 60+ Tagen ohne Besuch. Nach Kontakt- und Buchungsprüfung bleiben 47 E-Mail-Kontakte.":scenario==="sun"?"24 °C und nur 32 % erwartete Auslastung am späten Nachmittag. Eine kleine Club-Aktion könnte 8–14 zusätzliche Besuche bringen.":"90 % Regenwahrscheinlichkeit. Vormittags 58 % erwartete Auslastung, nachmittags bereits 92 %. Deshalb nur vormittags einladen."}</p><details><summary>Daten & Ausschlüsse ansehen</summary><p>{campaign==="return"?"78 − 18 ohne Kontaktfreigabe − 9 mit Nachricht in den letzten 14 Tagen − 4 mit kommender Buchung = 47. Push-Freigabe liegt für 31 dieser Familien vor.":"Nur Familien mit passender Kontaktfreigabe, ohne aktuelle Buchung und ohne Nachricht in den letzten 14 Tagen. Familien im Wiederbesuchssegment sind ausgeschlossen. Erwartete spontane Besuche sind eingerechnet."}</p><p>Quelle: fiktive Wetter-, CRM- und Buchungsdaten · 29.09.2026, 09:40. Potenziale dienen nur zur Illustration.</p></details></div><div className="form-row"><label>Kanal<Choice label="Kampagnenkanal" value={channel} onChange={setChannel} items={[{value:"email",label:"E-Mail"},{value:"push",label:"App-Push"}]}/></label><label>Versandzeit<Choice label="Versandzeit" value={sendTime} onChange={setSendTime} items={[{value:"today",label:"Heute, 17:00 Uhr"},{value:"tomorrow",label:"Morgen, 08:00 Uhr"}]}/></label></div><label className="field-label">Vorteil<Choice label="Kampagnenvorteil" value={offer} onChange={v=>{setOffer(v);setMessage(v==="none"?"Lust auf neue Spielmomente? Im genannten Zeitraum freuen wir uns auf euren Besuch. Sucht euch euren passenden Termin aus und reserviert eure Spielzeit.":v==="points"?"Zeit für neue Spielmomente! Bei eurem nächsten Besuch im genannten Aktionszeitraum sammelt ihr doppelte Club-Punkte auf euer Kinderticket. Wir freuen uns auf euch!":"Lust auf eine gemeinsame Spielpause? Zu eurem gebuchten Kinderticket im genannten Aktionszeitraum laden wir eine Begleitperson auf einen Kaffee ein. Wir freuen uns auf euch!")}} items={[{value:"coffee",label:"Ein Kaffee zum Kinderticket"},{value:"points",label:"Doppelte Club-Punkte"},{value:"none",label:"Einladung ohne Vorteil"}]}/></label><label className="field-label">Betreff<input maxLength={120} value={subject} onChange={e=>setSubject(e.target.value)}/></label><label className="field-label">Nachricht<textarea rows={4} value={message} onChange={e=>setMessage(e.target.value)}/></label></>:<div className="review-panel"><span className="review-check"><CheckCheck size={28}/></span><h2>Passt alles so?</h2><p>Deine Entscheidung wird in der Demo-Aktivität festgehalten.</p><dl><div><dt>Empfänger</dt><dd>{recipients} Familien mit {channel==="email"?"E-Mail":"Push"}-Freigabe</dd></div><div><dt>Zeitpunkt</dt><dd>{sendTime==="today"?"29.09.2026, 17:00":"30.09.2026, 08:00"}</dd></div><div><dt>Aktionszeitraum</dt><dd>{campaign==="return"?"30.09.–13.10.2026":scenario==="sun"?"30.09., 16–18 Uhr":"30.09., 09–12 Uhr"}</dd></div><div><dt>Vorteil</dt><dd>{offer==="coffee"?"1 Kaffee zum Kinderticket":offer==="points"?"Doppelte Club-Punkte":"Kein zusätzlicher Vorteil"}</dd></div></dl><div className="callout blue"><ShieldCheck size={20}/><p>Vor echtem Versand würden Kontaktfreigabe, Kapazität und Überschneidungen erneut geprüft.</p></div><p className="fine-print">Diese Freigabe simuliert den Ablauf. Sie versendet keine Nachrichten.</p></div>}</div>
 <div className="campaign-preview"><div className="preview-label"><span>VORSCHAU</span><span>{channel==="email"?<Mail size={16}/>:<Smartphone size={16}/>}</span></div><div className="message-preview"><div className="preview-brand"><span className="brand-mini">m</span>masulino.</div><span className="preview-kicker">ZEIT FÜR GEMEINSAME MOMENTE</span><h3>{subject||"Dein Betreff"}</h3><p>Hallo liebe Familie,</p><p>{message}</p><div className="preview-offer">{offer==="coffee"?<Coffee size={20}/>:offer==="points"?<Heart size={20}/>:<Ticket size={20}/>}<div><strong>{offer==="coffee"?"Eine kleine Pause geht auf uns.":offer==="points"?"Doppelte Freude. Doppelte Punkte.":"Wir freuen uns auf euch."}</strong><small>{campaign==="return"?"Gültig 30.09.–13.10.2026":scenario==="sun"?"30. September · 16–18 Uhr":"30. September · 09–12 Uhr"}</small></div></div><span className="preview-cta">Spielzeit buchen · nur Vorschau</span><small className="preview-legal">{offer==="coffee"?"Ein Kaffee je Familienbuchung mit Kinderticket. ":offer==="points"?"Doppelte Punkte auf das Kinderticket. ":""}Buchung nach Verfügbarkeit. {channel==="email"?"Abmelden jederzeit möglich.":"Push-Einstellungen im Familienkonto."}</small></div><div className="audience-summary"><Users size={19}/><div><strong>{recipients} passende Familien</strong><span>Kontaktfreigabe · Pause geprüft</span></div></div><span className="fine-print">Fiktiver Entwurf · Buchungsbutton nur als Vorschau</span></div></div>
 <div className="campaign-footer"><JellyButton variant="soft" onClick={()=>review?setReview(false):(snooze(campaign as Suggestion),setCampaign(null))}>{review?"Entwurf bearbeiten":"Morgen erinnern"}</JellyButton><span>{review?"Du behältst die Kontrolle.":"Noch nichts eingeplant."}</span><JellyButton variant="dark" disabled={!subject.trim()||!message.trim()||scenario==="full"&&campaign==="weather"} onClick={()=>review?planCampaign():setReview(true)}>{review?<><Check size={16} strokeWidth={1.8}/>Demo-Kampagne einplanen</>:"Freigabe prüfen"}</JellyButton></div></>}
 </DialogContent></Dialog>

 <Dialog open={rulesOpen} onOpenChange={setRulesOpen}><DialogContent className="rules-dialog" showCloseButton={false}><CloseDialog/><DialogTitle>Deine Agenten. Deine Regeln.</DialogTitle><DialogDescription>Für diese Demo gilt: Vorschläge vorbereiten, Freigabe abwarten.</DialogDescription>{(Object.keys(enabled) as Suggestion[]).map(k=><div className="rule-row" key={k}><div><strong>{k==="weather"?"Wetter-Agent":k==="return"?"Familien-Agent":"Betriebs-Agent"}</strong><p>{k==="weather"?"Ab 60 % Regenchance oder unter 40 % Auslastung":k==="return"?"Nach 60 Tagen ohne Besuch":"Bei einer Lücke im Schichtbedarf"}</p></div><Switch aria-label={(k==="weather"?"Wetter":k==="return"?"Familien":"Betrieb")+"-Hinweise"} checked={enabled[k]} onCheckedChange={v=>setEnabled(x=>({...x,[k]:v}))}/></div>)}<div className="rule-principles"><p><ShieldCheck size={17}/>Freigabe vor jeder externen Aktion</p><p><Clock3 size={17}/>Mindestens 14 Tage zwischen Kampagnen</p><p><Users size={17}/>Keine Einladungen ab 85 % erwarteter Auslastung</p><p><Mail size={17}/>Nur Kontakte mit passender Freigabe</p></div><JellyButton variant="dark" onClick={()=>setRulesOpen(false)}>Fertig</JellyButton></DialogContent></Dialog>
 <Dialog open={selectedArticle!==null} onOpenChange={v=>{if(!v)setSelectedArticle(null)}}><DialogContent className="article-dialog" showCloseButton={false}><CloseDialog/><Pill>DEMO-WISSEN</Pill><DialogTitle>{selectedArticle!==null?knowledge[selectedArticle].title:""}</DialogTitle><DialogDescription>Wissenskarte · Stand 29. September 2026</DialogDescription><p>{selectedArticle!==null?knowledge[selectedArticle].text:""}</p><div className="callout blue"><Info size={20}/><p>Diese Regeln illustrieren die Benutzeroberfläche. Sie sind noch keine bestätigten Masulino-Betriebsregeln.</p></div><JellyButton variant="dark" onClick={()=>{const t=knowledge[selectedArticle!].title;setSelectedArticle(null);ask(t)}}><Sparkles size={16} strokeWidth={1.8}/>Masu dazu fragen</JellyButton></DialogContent></Dialog>
 <Dialog open={detailBooking!==null} onOpenChange={v=>{if(!v)setDetailBooking(null)}}><DialogContent showCloseButton={false} className="view-card sm:max-w-none" onOpenAutoFocus={focusViewCardTitle}>{(()=>{const b=openBookingCard();if(!b)return <CloseDialog/>;return <BookingDetail booking={b} checkedIn={checkedIn.includes(b.id)} canRemove={canRemoveBooking} onCheckIn={()=>markCheckIn(b.id)} onRemove={()=>{void removeReservation(b.id, reservationVersion(b), b.name, b.time).then((ok)=>{if(ok)setDetailBooking(null)})}} />})()}</DialogContent></Dialog>
 <NewBookingDialog open={newBooking} onOpenChange={setNewBooking} workspaceReady={workspaceReady} anchorDate={anchorDate} packages={livePackages} onBooked={()=>{void fetchSectionBookings("bookings").then((refreshed)=>{if(refreshed) setLiveBookings(refreshed);});setBookingRevision((value)=>value+1);}} onDemoBooking={(booking)=>setExtraBookings((rows)=>[...rows,{id:"M-DEMO-"+(rows.length+1),time:booking.time,name:booking.name,detail:booking.detail,type:"Familie",color:"blue"}])} />
 <FeedbackWidget appId={view} appName={title} />
 <Toaster position="bottom-center" richColors/>
 </SidebarProvider>
}

export default function Home(){
 const [token, setToken] = useState<string | null>(null);
 useEffect(() => {
  setToken(new URLSearchParams(window.location.search).get("buchung") ?? "");
 }, []);
 if (token === null) {
  return <main className="staff-gate"><section className="surface staff-gate-card"><p className="eyebrow">MASULINO</p><h1 aria-live="polite">Anmeldung wird geprüft.</h1></section></main>;
 }
 if (token) return <GuestEditPage token={token} />;
 return <StaffAccess><Workspace/></StaffAccess>
}

function Concept(){return <div className="concept-content"><section className="concept-hero"><span className="eyebrow">DIE PRODUKTIDEE</span><h2>Weniger suchen.<br/>Mehr Spielraum.</h2><p>Ein vertrauter App-Arbeitsplatz, der mitdenkt: Du siehst deinen Betrieb, erkennst Chancen und entscheidest direkt dort, wo der Kontext sichtbar ist.</p><Pill>Designhypothese · September 2026</Pill></section><div className="concept-grid">{[{n:"01",t:"Apps geben Orientierung",p:"Buchungen, Kasse, Familien, Feiern und Team bleiben an einem festen Ort. Prioritäten dürfen sich ändern, die Navigation bleibt verlässlich."},{n:"02",t:"Agenten bereiten vor",p:"Aus Wetter, Nachfrage und Besuchshistorie entsteht ein konkreter Vorschlag mit Zielgruppe, Zeitraum und Entwurf. Du kannst prüfen, ändern oder vertagen."},{n:"03",t:"Antworten werden handhabbar",p:"Masu ergänzt Antworten um Buchungskarten, Kennzahlen und passende Aktionen. Quellen und Datenstand bleiben sichtbar."},{n:"04",t:"Die Entscheidung bleibt bei dir",p:"Kontaktfreigabe, Kapazitätsgrenze und Nachrichtenpause werden vor einer Aktion geprüft. Freigaben und Rücknahmen erscheinen in einer gemeinsamen Aktivität."}].map(x=><article className="surface" key={x.n}><span className="concept-index">{x.n}</span><h3>{x.t}</h3><p>{x.p}</p></article>)}</div><section className="surface research-section"><div className="section-head"><h2>Was aktuelle UX-Technologien ermöglichen</h2><Pill>Recherche · 29.09.2026</Pill></div><ResearchRow name="Agent UX" source="Microsoft Design" href="https://microsoft.design/articles/ux-design-for-agents/" text="Kontextbezogene Hinweise, sichtbare Unsicherheit und nachvollziehbare Kontrolle. Hier umgesetzt als priorisierte Vorschläge mit Begründung und Freigabe."/><ResearchRow name="Generative UI" source="Vercel AI SDK" href="https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces" text="Tool-Ergebnisse können passende UI-Komponenten erzeugen. Für Masulino: feste, geprüfte Karten für Buchungen, Auslastung und Kampagnen statt beliebig erzeugtem HTML."/><ResearchRow name="A2UI" source="Google Developers" href="https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/" text="Agenten können Oberflächen als strukturierte Daten aus einem erlaubten Komponenten-Katalog beschreiben. Interessant für mehrere spezialisierte Agenten; ein Kandidat für eine spätere Ausbaustufe."/><ResearchRow name="View Transitions" source="Chrome for Developers" href="https://developer.chrome.com/docs/web-platform/view-transitions" text="Browsergestützte Übergänge können Orientierung bei Kontextwechseln erhalten. Bewegung bleibt zurückhaltend und respektiert reduzierte Bewegung."/><p className="fine-print">Die Technologien wurden recherchiert; der Prototyp simuliert die Agenten lokal und verwendet keinen produktiven KI-, Wetter- oder Kampagnendienst.</p></section><section className="surface"><h2>So könnten die Szenarien zusammenspielen</h2><div className="scenario-notes"><div><CloudRain/><h3>Regen + freie Kapazität</h3><p>Prognose → belegte und spontane Plätze → geeignetes Zeitfenster → passende Kontakte → Entwurf → Freigabe. Kein Rabatt für ohnehin volle Zeiten.</p></div><div><Heart/><h3>Länger nicht besucht</h3><p>Abwesenheit → Kontaktfreigabe → Kampagnenpause → bevorstehende Buchungen → Ausschluss von Überschneidungen → Einladung mit passendem Vorteil.</p></div><div><Users/><h3>Volles Haus</h3><p>Werbung unterdrücken, Besetzung prüfen, Warteliste anbieten. Bei neuer Wetterlage vor dem Versand erneut rechnen.</p></div></div></section><section className="surface"><h2>Vom Prototyp zum ersten Produkt</h2><Table><TableHeader><TableRow><TableHead>Schritt</TableHead><TableHead>Umsetzungsvorschlag</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell>1 · Verlässliche Basis</TableCell><TableCell>Buchungen, Einlass, Familien und Rollen verbinden; gemeinsamen Datenstand und Quellen zeigen.</TableCell></TableRow><TableRow><TableCell>2 · Assistierter Betrieb</TableCell><TableCell>Wetter und Kapazität auswerten, Wissen abrufen, Kampagnen entwerfen. Freigaben, erneute Prüfung und Aktivitätsprotokoll ergänzen.</TableCell></TableRow><TableRow><TableCell>3 · Kunden-Roadmap</TableCell><TableCell>Webseite, Buchungszugang, Familienkonto und Treuepunkte zusammenführen. Reale Kampagnenergebnisse messen.</TableCell></TableRow></TableBody></Table><p className="fine-print">Kontextgrenze: Die vollständige Architektur aus dem anderen Chat war nicht abrufbar. Buchungszugang, Konto und Treuepunkte stammen aus der sichtbaren Projektzusammenfassung; weitere Module und Regeln sind Designvorschläge.</p></section><div className="info-inline"><RotateCcw size={18}/>Demo-Änderungen gelten in dieser Sitzung. Beim Neuladen beginnt der Prototyp wieder mit den Ausgangsdaten.</div></div>}
function ResearchRow({name,source,href,text}:{name:string;source:string;href:string;text:string}){return <div className="research-row"><div><h3>{name}</h3><a href={href} target="_blank" rel="noopener noreferrer">{source}<ExternalLink size={13}/></a></div><p>{text}</p></div>}
