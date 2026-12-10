import { useEffect, useMemo, useState } from "react"
import { AlertCircle, Loader2, Search } from "lucide-react"
import { FullScreen } from "@/src/components/ui/FullScreen"
import { Badge } from "@/src/components/ui/Badge"
import { UserContact } from "@/src/components/ui/UserContact"
import { type LicencePayment, describeDays, formatDate, formatTZS, methodLabel, paidAt } from "@/src/lib/licences"
import { matchesUser } from "@/src/lib/utils"
import {
  type EndsGroup, type OverviewShop, type SellingWeek, ENDS_LABEL, STATE_LABEL,
  dayAgo, endsGroup, loadOverviewShops, loadSellingWeek, quietRows, sellingRows, weekDays,
} from "@/src/lib/overviewShops"

/**
 * What is behind the Overview's "Paying shops" and "Shops selling this week"
 * cards, full screen: how they break down, and every shop by name with who to call.
 * Lists from lib/overviewShops.ts, which counts by the same rules as the cards.
 */

const matches = (s: OverviewShop, q: string) => {
  const t = q.trim().toLowerCase()
  return !t || s.name.toLowerCase().includes(t) || s.owners.some(o => matchesUser(o, t))
}

function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: string; count: number }[] }) {
  return (
    <div className="flex gap-1 rounded-lg bg-slate-200/70 p-1" role="tablist">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} data-testid={`tab-${t.id}`}
          className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${value === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
          {t.label} <span className="ml-1 tabular-nums text-slate-400">{t.count.toLocaleString()}</span>
        </button>
      ))}
    </div>
  )
}

/** The breakdown: a box per group with its count; a click shows only that group. */
function Groups<T extends string>({ groups, value, onChange }: { groups: { id: T; label: string; count: number; tone: string }[]; value: T | null; onChange: (v: T | null) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3" data-testid="breakdown">
      {groups.map(g => (
        <button key={g.id} onClick={() => onChange(value === g.id ? null : g.id)} aria-pressed={value === g.id} data-testid={`group-${g.id}`}
          className={`rounded-lg border p-2.5 text-left transition-colors sm:p-3 ${value === g.id ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-white hover:border-slate-300"}`}>
          <span className={`block text-xl font-bold tabular-nums sm:text-2xl ${g.tone}`}>{g.count.toLocaleString()}</span>
          <span className="block text-[11px] leading-tight text-slate-500 sm:text-xs">{g.label}</span>
        </button>
      ))}
    </div>
  )
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus-within:border-indigo-400">
      <Search className="h-4 w-4 shrink-0 text-slate-400" />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder="Shop, owner or phone" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400" data-testid="dialog-search" />
    </label>
  )
}

/** The shop and who to call about it. */
function ShopName({ shop }: { shop: OverviewShop }) {
  const c = shop.contact
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-slate-900">{shop.name}</p>
      <p className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
        {c ? <><span className="shrink-0">{c.name}</span><span className="shrink-0">·</span><UserContact phone={c.phone} email={c.email} /></> : "No owner found"}
      </p>
    </div>
  )
}

const stateBadge = (s: OverviewShop) => {
  const variant = s.state === "paying" ? "success" : s.state === "trial" ? "secondary" : "warning"
  return <Badge variant={variant} className="shrink-0 px-2 text-[10px]">{STATE_LABEL[s.state]}</Badge>
}

function Loading() {
  return <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading the shops…</p>
}
function Failed({ error }: { error: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
    </div>
  )
}
function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-slate-500" data-testid="dialog-empty">{text}</p>
}

// ---------------------------------------------------------------- Paying shops

export function PayingShopsDialog({ open, onClose, payments }: { open: boolean; onClose: () => void; payments: LicencePayment[] }) {
  const [shops, setShops] = useState<OverviewShop[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<"paying" | "trial">("paying")
  const [group, setGroup] = useState<EndsGroup | null>(null)
  const [query, setQuery] = useState("")

  useEffect(() => {
    if (!open) return
    setShops(null); setError(null)
    loadOverviewShops(payments).then(setShops).catch(e => setError(e?.message ?? String(e)))
  }, [open, payments])

  const inTab = useMemo(() => (shops ?? [])
    .filter(s => s.state === tab)
    .sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.name.localeCompare(b.name)), [shops, tab])
  const count = (st: string) => (shops ?? []).filter(s => s.state === st).length
  const owing = inTab.filter(s => s.owed > 0)
  const rows = inTab.filter(s => (!group || endsGroup(s.daysLeft) === group) && matches(s, query))
  const groups = (["week", "month", "later"] as EndsGroup[]).map(id => ({
    id, label: tab === "trial" ? ENDS_LABEL[id].replace("Ends", "Trial ends").replace("left", "of trial left") : ENDS_LABEL[id],
    count: inTab.filter(s => endsGroup(s.daysLeft) === id).length,
    tone: id === "week" ? "text-amber-600" : "text-slate-900",
  }))

  return (
    <FullScreen isOpen={open} onClose={onClose} title="Paying shops"
      description="Shops whose licence is running, and who have paid for it. Trial shops on the second tab.">
      <div className="space-y-3 sm:space-y-4" data-testid="paying-dialog">
        {error ? <Failed error={error} /> : !shops ? <Loading /> : (
          <>
            <Tabs value={tab} onChange={v => { setTab(v); setGroup(null) }}
              tabs={[{ id: "paying", label: "Paying", count: count("paying") }, { id: "trial", label: "On trial", count: count("trial") }]} />
            <Groups<EndsGroup> groups={groups} value={group} onChange={setGroup} />
            {tab === "paying" && owing.length > 0 && (
              <p className="text-xs text-amber-700" data-testid="owing-line">
                {owing.length} of them renewed before paying: {formatTZS(owing.reduce((t, s) => t + s.owed, 0))} still to come in.
              </p>
            )}
            <SearchBox value={query} onChange={setQuery} />
            {rows.length === 0 ? <Empty text={query || group ? "No shop matches." : tab === "paying" ? "No paying shops yet." : "No shops on trial."} /> : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 shadow-sm" data-testid="shop-list">
                {rows.map(s => {
                  const soon = s.daysLeft != null && s.daysLeft <= 7
                  const last = s.lastPayment
                  return (
                    <li key={s.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-testid="shop-row" data-shop={s.id}>
                      <ShopName shop={s} />
                      <div className="shrink-0 text-xs sm:text-right">
                        <p className={soon ? "font-semibold text-amber-700" : "text-slate-700"}>
                          {tab === "trial" ? "Trial ends" : "Ends"} {formatDate(s.licence?.expiry_date)}
                          {s.daysLeft != null && <> · {describeDays(s.daysLeft)}</>}
                        </p>
                        <p className="text-slate-500">
                          {tab === "trial"
                            ? <>Opened {formatDate(s.created_at)}</>
                            : last ? <>Last paid {formatTZS(Number(last.amount))} · {formatDate(paidAt(last))} · {methodLabel(last.method)}</>
                            : s.owed > 0 ? "Renewed before paying" : "No payment on record (licence set as paid)"}
                          {s.owed > 0 && <Badge variant="warning" className="ml-1.5 px-1.5 py-0 text-[10px]">Owes {formatTZS(s.owed)}</Badge>}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </FullScreen>
  )
}

// ---------------------------------------------------------------- Selling this week

type SellGroup = "every" | "most" | "some"
const SELL_LABEL: Record<SellGroup, string> = { every: "Sold every day", most: "Sold on 4–6 days", some: "Sold on 1–3 days" }
const sellGroup = (days: number): SellGroup => (days >= 7 ? "every" : days >= 4 ? "most" : "some")

function WeekStrip({ week, days }: { week: SellingWeek; days: string[] }) {
  const sold = new Set(days)
  return (
    <span className="inline-flex gap-0.5" aria-label={`Sold on ${days.length} of 7 days`}>
      {weekDays(week).map(d => (
        <span key={d} title={`${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${sold.has(d) ? ": sold" : ": no sale"}`}
          className={`h-3 w-3 rounded-sm ${sold.has(d) ? "bg-emerald-500" : "bg-slate-200"}`} data-sold={sold.has(d) ? "1" : "0"} />
      ))}
    </span>
  )
}

export function SellingShopsDialog({ open, onClose, payments }: { open: boolean; onClose: () => void; payments: LicencePayment[] }) {
  const [data, setData] = useState<{ shops: OverviewShop[]; week: SellingWeek } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<"selling" | "quiet">("selling")
  const [group, setGroup] = useState<SellGroup | null>(null)
  const [query, setQuery] = useState("")

  useEffect(() => {
    if (!open) return
    setData(null); setError(null)
    Promise.all([loadOverviewShops(payments), loadSellingWeek()])
      .then(([shops, week]) => setData({ shops, week }))
      .catch(e => setError(e?.message ?? String(e)))
  }, [open, payments])

  const selling = useMemo(() => (data ? sellingRows(data.shops, data.week) : []), [data])
  const quiet = useMemo(() => (data ? quietRows(data.shops, data.week) : []), [data])
  const byState = (st: string) => selling.filter(r => r.shop.state === st).length
  const others = selling.length - byState("paying") - byState("trial")
  const rows = selling.filter(r => (!group || sellGroup(r.activeDays) === group) && matches(r.shop, query))
  const quietShown = quiet.filter(r => matches(r.shop, query))
  const week = data?.week
  const range = week ? `${formatDate(`${week.week_from}T12:00:00Z`)} – ${formatDate(`${week.today}T12:00:00Z`)}` : ""

  return (
    <FullScreen isOpen={open} onClose={onClose} title="Shops selling this week"
      description={week ? `At least one sale in the last 7 days (${range}).` : "At least one sale in the last 7 days."}>
      <div className="space-y-3 sm:space-y-4" data-testid="selling-dialog">
        {error ? <Failed error={error} /> : !data || !week ? <Loading /> : (
          <>
            <Tabs value={tab} onChange={v => { setTab(v); setGroup(null) }}
              tabs={[{ id: "selling", label: "Selling", count: selling.length }, { id: "quiet", label: "No sale this week", count: quiet.length }]} />
            {tab === "selling" ? (
              <>
                <Groups<SellGroup> value={group} onChange={setGroup}
                  groups={(["every", "most", "some"] as SellGroup[]).map(id => ({ id, label: SELL_LABEL[id], count: selling.filter(r => sellGroup(r.activeDays) === id).length, tone: id === "every" ? "text-emerald-600" : "text-slate-900" }))} />
                <p className="text-xs text-slate-500" data-testid="licence-mix">
                  By licence: {byState("paying")} paying · {byState("trial")} on trial{others > 0 && <> · {others} with the licence ended or off</>}.
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-500">Shops with a working licence (paying or on trial) that recorded no sale in these 7 days: worth a call.</p>
            )}
            <SearchBox value={query} onChange={setQuery} />
            {tab === "selling" ? (
              rows.length === 0 ? <Empty text={query || group ? "No shop matches." : "No shop has sold in the last 7 days."} /> : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 shadow-sm" data-testid="shop-list">
                  {rows.map(({ shop, sell, activeDays }) => (
                    <li key={shop.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-testid="shop-row" data-shop={shop.id}>
                      <div className="flex min-w-0 items-center gap-2">
                        <ShopName shop={shop} />
                        {stateBadge(shop)}
                      </div>
                      <div className="shrink-0 text-xs sm:text-right">
                        <p className="flex items-center gap-2 text-slate-700 sm:justify-end">
                          <WeekStrip week={week} days={sell.days} />
                          <span className="font-semibold">{activeDays} of 7 days</span>
                        </p>
                        <p className="text-slate-500">
                          {sell.sales.toLocaleString()} sale{sell.sales === 1 ? "" : "s"} · {formatTZS(sell.revenue)}
                          {sell.people > 1 && <> · {sell.people} people</>}
                          {sell.last_day && <> · last sale {dayAgo(sell.last_day, week.today)}</>}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              quietShown.length === 0 ? <Empty text={query ? "No shop matches." : "Every shop with a working licence sold this week."} /> : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 shadow-sm" data-testid="shop-list">
                  {quietShown.map(({ shop, lastDay }) => (
                    <li key={shop.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-testid="shop-row" data-shop={shop.id}>
                      <div className="flex min-w-0 items-center gap-2">
                        <ShopName shop={shop} />
                        {stateBadge(shop)}
                      </div>
                      <div className="shrink-0 text-xs sm:text-right">
                        <p className="text-slate-700">{lastDay ? <>Last sale {dayAgo(lastDay, week.today)} ({formatDate(`${lastDay}T12:00:00Z`)})</> : "No sale in the last 30 days"}</p>
                        <p className="text-slate-500">{shop.state === "trial" ? "Trial ends" : "Licence ends"} {shop.daysLeft != null ? describeDays(shop.daysLeft) : "—"}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}
            <p className="pt-1 text-[11px] text-slate-400">
              Counted from the sales that have reached the server, by Tanzanian day. A shop working without internet shows its sales once its phone or computer syncs.
            </p>
          </>
        )}
      </div>
    </FullScreen>
  )
}
