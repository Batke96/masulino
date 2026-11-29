/** Eurocent prices the website form uses for birthday and group previews. */

const CAMPAIGN_START = "2026-11-09";
const CAMPAIGN_END = "2026-12-22";

const BIRTHDAY_COMFORT = 1480;
const BIRTHDAY_DELUXE = 2180;
const BIRTHDAY_ADULT = 830;
const BIRTHDAY_ADULT_EXTRA = 250;
const BIRTHDAY_COMFORT_WEEKDAY = 1240;
const BIRTHDAY_COMFORT_WEEKEND = 1360;
const BIRTHDAY_DELUXE_WEEKDAY = 2080;
const BIRTHDAY_DELUXE_WEEKEND = 2180;
const ADULT_WEEKDAY = 590;
const ADULT_WEEKEND = 690;
const TODDLER_WEEKDAY = 740;
const TODDLER_WEEKEND = 840;
const TODDLER_BEFORE = 1480;
const TODDLER_REGULAR = 840;

const GROUP_MIN_CHILDREN = 20;
const GROUP_FIRST_TIER = 990;
const GROUP_SECOND_TIER = 890;
const GROUP_THIRD_TIER = 790;
const GROUP_COMPANION = 830;

function isWeekend(iso: string): boolean {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function campaignRate(iso: string): "weekday" | "weekend" | null {
  if (iso < CAMPAIGN_START || iso > CAMPAIGN_END) return null;
  return isWeekend(iso) ? "weekend" : "weekday";
}

export function birthdayPreviewTotal(args: {
  paket: "comfort" | "deluxe";
  kinder: number;
  erwachsene: number;
  erwachsenenZusatz: boolean;
  datum: string;
  kleinkinder: number;
}): number {
  const rate = campaignRate(args.datum);
  let child: number;
  let adult: number;
  let toddler: number;
  if (rate === "weekend") {
    child = args.paket === "deluxe" ? BIRTHDAY_DELUXE_WEEKEND : BIRTHDAY_COMFORT_WEEKEND;
    adult = ADULT_WEEKEND;
    toddler = TODDLER_WEEKEND;
  } else if (rate === "weekday") {
    child = args.paket === "deluxe" ? BIRTHDAY_DELUXE_WEEKDAY : BIRTHDAY_COMFORT_WEEKDAY;
    adult = ADULT_WEEKDAY;
    toddler = TODDLER_WEEKDAY;
  } else {
    child = args.paket === "deluxe" ? BIRTHDAY_DELUXE : BIRTHDAY_COMFORT;
    adult = BIRTHDAY_ADULT;
    toddler = args.datum < CAMPAIGN_START ? TODDLER_BEFORE : TODDLER_REGULAR;
  }
  let sum = args.kinder * child + args.erwachsene * adult + args.kleinkinder * toddler;
  if (args.erwachsenenZusatz) sum += args.erwachsene * BIRTHDAY_ADULT_EXTRA;
  return sum;
}

function groupChildUnit(children: number): number {
  if (children >= 80) return GROUP_THIRD_TIER;
  if (children >= 50) return GROUP_SECOND_TIER;
  return GROUP_FIRST_TIER;
}

export function kitaPreviewTotal(kinder: number, begleitpersonen: number): number {
  const billed = Math.max(kinder, GROUP_MIN_CHILDREN);
  return billed * groupChildUnit(kinder) + begleitpersonen * GROUP_COMPANION;
}
