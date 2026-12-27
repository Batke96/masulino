import {
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  Eye,
  FolderOpen,
  Pencil,
  Ban,
  LockOpen,
  ImagePlus,
  Mail,
  MailOpen,
  Plus,
  Reply,
  RefreshCcw,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Undo2,
  UserCheck,
  UserPlus,
  X,
  type LucideIcon,
} from "lucide-react"

export type ActionTone = "neutral" | "present" | "danger"

export type ActionId =
  | "open"
  | "checkIn"
  | "remove"
  | "add"
  | "folder"
  | "previous"
  | "next"
  | "edit"
  | "save"
  | "discard"
  | "cancel"
  | "close"
  | "reset"
  | "undo"
  | "accept"
  | "reject"
  | "search"
  | "propose"
  | "reload"
  | "invite"
  | "suspend"
  | "restore"
  | "reschedule"
  | "cancelReservation"
  | "compose"
  | "markRead"
  | "reply"
  | "showImages"
  | "settings"
  | "sendMail"
  | "upload"

export type ActionDefinition = {
  verb: string
  icon: string
  label: string
  pressedLabel?: string
  tone: ActionTone
  undo?: "fuse"
  unambiguous: boolean
}

export const actionCatalog: Record<ActionId, ActionDefinition> = {
  open: { verb: "Öffnen", icon: "Eye", label: "Öffnen", tone: "neutral", unambiguous: true },
  checkIn: { verb: "Check-in", icon: "UserCheck", label: "Check-in", pressedLabel: "Aufheben", tone: "present", undo: "fuse", unambiguous: true },
  remove: { verb: "Entfernen", icon: "Trash2", label: "Entfernen", tone: "danger", undo: "fuse", unambiguous: true },
  add: { verb: "Hinzufügen", icon: "Plus", label: "Hinzufügen", tone: "neutral", unambiguous: false },
  folder: { verb: "Tagesmappe", icon: "FolderOpen", label: "Tagesmappe", tone: "neutral", unambiguous: false },
  previous: { verb: "Zurück", icon: "ChevronLeft", label: "Zurück", tone: "neutral", unambiguous: true },
  next: { verb: "Vor", icon: "ChevronRight", label: "Vor", tone: "neutral", unambiguous: true },
  edit: { verb: "Bearbeiten", icon: "Pencil", label: "Bearbeiten", tone: "neutral", unambiguous: true },
  save: { verb: "Speichern", icon: "Check", label: "Speichern", tone: "present", unambiguous: false },
  discard: { verb: "Verwerfen", icon: "Undo2", label: "Verwerfen", tone: "neutral", unambiguous: false },
  cancel: { verb: "Abbrechen", icon: "CornerUpLeft", label: "Abbrechen", tone: "neutral", unambiguous: true },
  close: { verb: "Schließen", icon: "X", label: "Schließen", tone: "danger", unambiguous: true },
  reset: { verb: "Zurücksetzen", icon: "RefreshCcw", label: "Zurücksetzen", tone: "neutral", unambiguous: true },
  undo: { verb: "Rückgängig", icon: "RotateCcw", label: "Rückgängig", tone: "neutral", unambiguous: true },
  accept: { verb: "Annehmen", icon: "CalendarCheck", label: "Annehmen", tone: "present", undo: "fuse", unambiguous: false },
  reject: { verb: "Ablehnen", icon: "CalendarX", label: "Ablehnen", tone: "danger", undo: "fuse", unambiguous: true },
  search: { verb: "Suchen", icon: "Search", label: "Suchen", tone: "neutral", unambiguous: true },
  propose: { verb: "Vorschlagen", icon: "Sparkles", label: "Planvorschlag", tone: "neutral", unambiguous: false },
  reload: { verb: "Nachladen", icon: "RefreshCw", label: "Nachladen", tone: "neutral", unambiguous: false },
  invite: { verb: "Einladen", icon: "UserPlus", label: "Einladen", tone: "neutral", unambiguous: false },
  suspend: { verb: "Sperren", icon: "Ban", label: "Sperren", tone: "danger", undo: "fuse", unambiguous: true },
  restore: { verb: "Wiederherstellen", icon: "LockOpen", label: "Wiederherstellen", tone: "present", unambiguous: true },
  reschedule: { verb: "Verschieben", icon: "CalendarClock", label: "Verschieben", tone: "neutral", unambiguous: false },
  cancelReservation: { verb: "Stornieren", icon: "CalendarOff", label: "Stornieren", tone: "danger", undo: "fuse", unambiguous: true },
  compose: { verb: "Schreiben", icon: "Mail", label: "Schreiben", tone: "neutral", unambiguous: true },
  markRead: { verb: "Gelesen", icon: "MailOpen", label: "Gelesen", pressedLabel: "Ungelesen", tone: "neutral", unambiguous: true },
  reply: { verb: "Antworten", icon: "Reply", label: "Antworten", tone: "neutral", unambiguous: true },
  showImages: { verb: "Bilder laden", icon: "ImagePlus", label: "Bilder laden", tone: "neutral", unambiguous: true },
  settings: { verb: "Regeln", icon: "Settings", label: "Regeln zur automatischen Annahme", tone: "neutral", unambiguous: true },
  sendMail: { verb: "Senden", icon: "Send", label: "Senden", tone: "neutral", unambiguous: true },
  upload: { verb: "Hochladen", icon: "Upload", label: "Hochladen", tone: "neutral", unambiguous: true },
}

const icons: Record<ActionDefinition["icon"], LucideIcon> = {
  Eye,
  UserCheck,
  Trash2,
  Plus,
  FolderOpen,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Check,
  Undo2,
  CornerUpLeft,
  X,
  RefreshCcw,
  RefreshCw,
  RotateCcw,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  CalendarX,
  Ban,
  LockOpen,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  ImagePlus,
  Mail,
  MailOpen,
  Reply,
  Send,
  Upload,
}

export function actionIcon(id: ActionId): LucideIcon {
  return icons[actionCatalog[id].icon]
}
