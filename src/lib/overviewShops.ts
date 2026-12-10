import { supabase, fetchAllRecords, apiFetch } from "@/src/lib/supabase"
import { type LicencePayment, type Owner, attachOwners, contactFor, daysFromNow, isMoney, isOwed, paidAt } from "@/src/lib/licences"

/**
 * The shops behind two Overview cards, "Paying shops" and "Shops selling this
 * week", so a click shows their names and how they break down.
 *
 * The cards' numbers come from superadmin_overview() on the server. The lists
 * here follow the very same rules (hasPaid, licenceState), so they add up to
 * the same numbers. Change one, change the other.
 */

const DAY = 86_400_000

export type LicenceState = "paying" | "trial" | "trial_ended" | "ended" | "blocked" | "off" | "none"

export const STATE_LABEL: Record<LicenceState, string> = {
  paying: "Paying",
  trial: "On trial",
  trial_ended: "Trial ended",
  ended: "Licence ended",
  blocked: "Blocked",
  off: "Licence off",
  none: "No licence",
}

export interface OverviewShop {
  id: string
  name: string
  created_at: string
  created_by: string | null
  owners: Owner[]
  /** Who to call: the owner who created it first. */
  contact: Owner | null
  licence: { expiry_date: string; status: string; is_trial: boolean | null } | null
  paid: boolean
  state: LicenceState
  /** Days until the licence ends (negative: ended that long ago). */
  daysLeft: number | null
  lastPayment: LicencePayment | null
  owed: number
}

interface RawShop {
  id: string
  name: string
  created_at: string
  created_by: string | null
  licenses: any
}

/**
 * superadmin_overview()'s "paid": any payment of more than 0 (owed ones
 * included) once the shop has payments recorded; before that, a licence that
 * is not a trial, or that runs more than 15 days past the shop's opening.
 */
export function hasPaid(shop: Pick<RawShop, "created_at">, licence: OverviewShop["licence"], payments: Pick<LicencePayment, "amount">[]): boolean {
  if (payments.length) return payments.some(p => Number(p.amount) > 0)
  if (!licence) return false
  return licence.is_trial === false || new Date(licence.expiry_date).getTime() > new Date(shop.created_at).getTime() + 15 * DAY
}

/** Where a shop stands, as the Overview counts it: paying = active, not ended, and paid. */
export function licenceState(licence: OverviewShop["licence"], paid: boolean, now = Date.now()): LicenceState {
  if (!licence) return "none"
  if (licence.status === "blocked") return "blocked"
  const running = new Date(licence.expiry_date).getTime() > now
  if (licence.status !== "active") return running ? "off" : paid ? "ended" : "trial_ended"
  if (running) return paid ? "paying" : "trial"
  return paid ? "ended" : "trial_ended"
}

export function classifyShops(shops: (RawShop & { owners: Owner[] })[], payments: LicencePayment[], now = Date.now()): OverviewShop[] {
  const byShop = new Map<string, LicencePayment[]>()
  for (const p of payments) byShop.set(p.shop_id, [...(byShop.get(p.shop_id) ?? []), p])
  return shops.map(s => {
    const raw = Array.isArray(s.licenses) ? s.licenses[0] : s.licenses
    // An empty status is not "active" (the SQL's status = 'active' is not true for it).
    const licence = raw ? { expiry_date: raw.expiry_date, status: raw.status ?? "", is_trial: raw.is_trial ?? null } : null
    const mine = byShop.get(s.id) ?? []
    const paid = hasPaid(s, licence, mine)
    const money = mine.filter(isMoney).sort((a, b) => paidAt(b).localeCompare(paidAt(a)))
    return {
      id: s.id,
      name: s.name,
      created_at: s.created_at,
      created_by: s.created_by,
      owners: s.owners,
      contact: contactFor(s),
      licence,
      paid,
      state: licenceState(licence, paid, now),
      daysLeft: licence?.expiry_date ? daysFromNow(licence.expiry_date, now) : null,
      lastPayment: money[0] ?? null,
      owed: mine.filter(isOwed).reduce((t, p) => t + (Number(p.amount) || 0), 0),
    }
  })
}

/** Every shop with its licence and owners (the same reads as Licences & Payments). */
export async function loadOverviewShops(payments: LicencePayment[]): Promise<OverviewShop[]> {
  const [shops, owners] = await Promise.all([
    fetchAllRecords(
      supabase
        .from("shops")
        .select("id, name, created_at, created_by, licenses(id, expiry_date, status, is_trial)")
        .order("created_at", { ascending: false }),
    ),
    fetchAllRecords(
      supabase
        .from("users")
        .select("id, name, email, phone, shop_id")
        .in("role", ["boss", "admin"]),
    ),
  ])
  return classifyShops(attachOwners(shops as RawShop[], owners as Owner[]), payments)
}

/** "Ends within 7 days" etc.: how soon a licence (or trial) runs out. */
export type EndsGroup = "week" | "month" | "later"
export const ENDS_LABEL: Record<EndsGroup, string> = { week: "Ends within 7 days", month: "Ends in 8–30 days", later: "More than 30 days left" }
export function endsGroup(daysLeft: number | null): EndsGroup {
  return daysLeft == null || daysLeft > 30 ? "later" : daysLeft <= 7 ? "week" : "month"
}

// ---------------------------------------------------------------- selling

export interface SellingShop {
  shop_id: string
  days: string[]
  sales: number
  revenue: number
  people: number
  last_day: string | null
}

export interface SellingWeek {
  /** Today and the first of the 7 days, Tanzanian calendar ("2026-12-10"). */
  today: string
  week_from: string
  shops: SellingShop[]
}

/** The week's sales per shop, from the daily totals (api/index.ts /api/overview/selling). */
export async function loadSellingWeek(): Promise<SellingWeek> {
  const res = await apiFetch("/api/overview/selling")
  const body = await res.json().catch(() => null)
  if (!res.ok || !body || !Array.isArray(body.shops)) {
    if (res.status === 404) throw new Error("This list needs the latest Superadmin deployed (it reads the sales through the Superadmin's server).")
    throw new Error(body?.error || `Could not read this week's sales (${res.status}).`)
  }
  return body as SellingWeek
}

/** The 7 days of the week, oldest first. */
export function weekDays(week: Pick<SellingWeek, "today">): string[] {
  const out: string[] = []
  const d = new Date(`${week.today}T00:00:00Z`)
  for (let i = 6; i >= 0; i--) out.push(new Date(d.getTime() - i * DAY).toISOString().slice(0, 10))
  return out
}

export interface SellingRow {
  shop: OverviewShop
  sell: SellingShop
  /** Days with a sale among the 7 shown (a phone dated ahead can sell "tomorrow"). */
  activeDays: number
}

/** The shops that sold this week (the card's number), busiest first. */
export function sellingRows(shops: OverviewShop[], week: SellingWeek): SellingRow[] {
  const byId = new Map(shops.map(s => [s.id, s]))
  return week.shops
    .filter(x => x.days.length > 0)
    .map(sell => ({
      sell,
      activeDays: Math.min(7, sell.days.length),
      // A shop deleted since its sales: still counted on the card, so still listed.
      shop: byId.get(sell.shop_id) ?? { id: sell.shop_id, name: "(shop removed)", created_at: "", created_by: null, owners: [], contact: null, licence: null, paid: false, state: "none" as const, daysLeft: null, lastPayment: null, owed: 0 },
    }))
    .sort((a, b) => b.activeDays - a.activeDays || b.sell.sales - a.sell.sales || a.shop.name.localeCompare(b.shop.name))
}

/** Shops with a working licence (paying or on trial) and no sale this week: the ones to call. */
export function quietRows(shops: OverviewShop[], week: SellingWeek): { shop: OverviewShop; lastDay: string | null }[] {
  const sold = new Map(week.shops.map(s => [s.shop_id, s]))
  return shops
    .filter(s => (s.state === "paying" || s.state === "trial") && !(sold.get(s.id)?.days.length))
    .map(s => ({ shop: s, lastDay: sold.get(s.id)?.last_day ?? null }))
    .sort((a, b) => Number(b.shop.state === "paying") - Number(a.shop.state === "paying") || (b.lastDay ?? "").localeCompare(a.lastDay ?? "") || a.shop.name.localeCompare(b.shop.name))
}

/** "today", "yesterday", "5 days ago" for a Tanzanian day against today's. */
export function dayAgo(day: string, today: string): string {
  const n = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY)
  if (n < 0) return `dated ${-n === 1 ? "tomorrow" : `${-n} days ahead`} (a device's clock is wrong)`
  return n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`
}
