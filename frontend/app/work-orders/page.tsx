'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Topbar from '../components/Topbar'
import { API_BASE } from '../../lib/api'
import {
  Activity, AlertTriangle, BarChart3, Bell, Bot, Box, Check, ChevronDown, ChevronRight,
  CloudRain, Cpu, Database, Gauge, HardHat, Layers3, MapPin, Menu, Network, Search,
  Settings, ShieldCheck, SlidersHorizontal, Users, Wrench, X, Zap, Languages, Copy
} from 'lucide-react'

type LangCode = 'en' | 'hi' | 'gu'

function buildFieldChecklist(order: any, lang: LangCode): string {
  const asset = `${order.asset_id} (${order.asset_name || 'Substation Asset'})`
  const crew = order.crew_name || 'Field Crew'
  const note = order.notes || `${order.type} inspection required`

  if (lang === 'hi') {
    return [
      `⚡ *GRIDGUARD AI - फील्ड कार्य निर्देश (${order.work_order_id})*`,
      `📍 उपकरण: ${asset}`,
      `👷 टीम: ${crew} | प्राथमिकता: ${order.priority}`,
      `📋 कार्य: ${note}`,
      ``,
      `✅ *चेकलिस्ट (पोल/सबस्टेशन पर जांच करें):*`,
      `1. सुरक्षा लॉकआउट और PPE किट जांचें।`,
      `2. ट्रांसफॉर्मर ऑयल लेवल और सिलिका जेल ब्रीदर देखें।`,
      `3. R / Y / B फेज करंट और न्यूट्रल क्लैंप तापमान मापें।`,
      `4. कार्य पूरा होने के बाद फोटो लेकर कंट्रोल रूम को भेजें।`,
    ].join('\n')
  }

  if (lang === 'gu') {
    return [
      `⚡ *GRIDGUARD AI - ફીલ્ડ વર્ક ચેકલિસ્ટ (${order.work_order_id})*`,
      `📍 સાધન: ${asset}`,
      `👷 ટીમ: ${crew} | પ્રાથમિકતા: ${order.priority}`,
      `📋 કામગીરી: ${note}`,
      ``,
      `✅ *ચેકલિસ્ટ (સબસ્ટેશન/પોલ પર તપાસો):*`,
      `1. સેફ્ટી લોકઆઉટ અને PPE કીટ તપાસો.`,
      `2. ટ્રાન્સફોર્મર ઓઈલ લેવલ અને સિલિકા જેલ બ્રીધર જુઓ.`,
      `3. R / Y / B ફેઝ કરંટ અને ન્યુટ્રલ ક્લેમ્પ તાપમાન માપો.`,
      `4. કામ પૂર્ણ થયા પછી ફોટો પાડી કંટ્રોલ રૂમને મોકલો.`,
    ].join('\n')
  }

  return [
    `⚡ *GRIDGUARD AI - FIELD WORK ORDER (${order.work_order_id})*`,
    `📍 Asset: ${asset}`,
    `👷 Crew: ${crew} | Priority: ${order.priority}`,
    `📋 Task: ${note}`,
    ``,
    `✅ *Field Checklist:*`,
    `1. Verify LOTO isolation & PPE compliance before inspection.`,
    `2. Check transformer oil level, breather silica gel & radiator fans.`,
    `3. Measure R / Y / B phase currents & clamp temperature.`,
    `4. Upload completion photo & status to close RCA timeline.`,
  ].join('\n')
}



function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'red' | 'amber' | 'green' | 'blue' }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

export default function WorkOrders() {
  const [activeNav, setActiveNav] = useState('Work Orders')
  const [mobileNav, setMobileNav] = useState(false)
  const [loading, setLoading] = useState(true)
  const [orders, setOrders] = useState<any[]>([])
  const [crews, setCrews] = useState<any[]>([])
  const [filter, setFilter] = useState('ALL')
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null)
  const [lang, setLang] = useState<LangCode>('en')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    async function fetchData() {
      try {
        const [ordersRes, crewsRes] = await Promise.all([
          fetch(`${API_BASE}/api/work-orders`, { credentials: 'include' }).then(r => r.json()),
          fetch(`${API_BASE}/api/crews`, { credentials: 'include' }).then(r => r.json())
        ])
        setOrders(ordersRes.data || [])
        setCrews(crewsRes.data || [])
      } catch (err) {
        console.error('Error fetching data', err)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [])

  const filteredOrders = orders.filter(o => filter === 'ALL' || o.status === filter)

  if (loading) return <div className="flex items-center justify-center h-screen w-full"><div className="pulse-dot w-6 h-6" /></div>

  return <>
    <main className="main-area">
      <Topbar />

      <div className="content">
        <div className="page-heading">
          <div>
            <div className="breadcrumb">OPERATIONS / <span>WORK ORDERS</span></div>
            <h1>Maintenance Engine</h1>
            <p>Predictive dispatch and crew management.</p>
          </div>
          <div className="heading-actions">
            <button className="button primary"><Wrench size={15} /> Create Order</button>
          </div>
        </div>

        <div className="dashboard-grid">
          <section className="panel" style={{ gridColumn: 'span 8' }}>
            <div className="panel-head">
              <div>
                <div className="eyebrow">FIELD OPERATIONS</div>
                <h2>Work Orders Queue</h2>
              </div>
              <div className="range-tabs">
                {['ALL', 'NEW', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED'].map((f) => 
                  <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f.replace('_', ' ')}</button>
                )}
              </div>
            </div>
            <div className="table-wrap mt-4">
              <table>
                <thead>
                  <tr>
                    <th>ORDER ID</th>
                    <th>ASSET</th>
                    <th>TYPE & PRIORITY</th>
                    <th>STATUS</th>
                    <th>CREW</th>
                    <th>DUE DATE</th>
                    <th>DISPATCH</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map(order => (
                    <tr key={order.work_order_id}>
                      <td><strong>{order.work_order_id}</strong></td>
                      <td>
                        <div className="asset-name">
                          <div>
                            <Link href={`/assets/${order.asset_id}`}><strong>{order.asset_id}</strong></Link>
                            <span>{order.asset_name}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Badge tone={order.priority === 'CRITICAL' ? 'red' : order.priority === 'HIGH' ? 'amber' : 'neutral'}>
                          {order.priority}
                        </Badge>
                        <span className="ml-2 text-sm text-[var(--muted-foreground)]">{order.type}</span>
                      </td>
                      <td>
                        <Badge tone={order.status === 'COMPLETED' ? 'green' : order.status === 'NEW' ? 'red' : 'blue'}>
                          {order.status}
                        </Badge>
                      </td>
                      <td>{order.crew_name || 'Unassigned'}</td>
                      <td>{order.due_date ? new Date(order.due_date).toLocaleDateString() : 'N/A'}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrder(order)
                            setCopied(false)
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--primary)] hover:border-[var(--primary)]"
                        >
                          <Languages size={13} /> Checklist
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredOrders.length === 0 && (
                    <tr><td colSpan={7} className="text-center text-[var(--muted-foreground)] py-8">No work orders match this filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" style={{ gridColumn: 'span 4' }}>
            <div className="panel-head">
              <div>
                <div className="eyebrow">RESOURCE MANAGEMENT</div>
                <h2>Crew Status</h2>
              </div>
            </div>
            <div className="mt-4 space-y-4">
              {crews.map(crew => (
                <div key={crew.crew_id} className="flex justify-between items-center p-3 bg-[var(--background)] rounded border border-[var(--border)]">
                  <div>
                    <div className="flex items-center">
                      <HardHat size={14} className="mr-2 text-[var(--muted-foreground)]" />
                      <strong className="text-sm">{crew.crew_name}</strong>
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)] mt-1">{crew.region} · {crew.specialty}</div>
                  </div>
                  <Badge tone={crew.status === 'AVAILABLE' ? 'green' : crew.status === 'EN_ROUTE' ? 'blue' : 'amber'}>
                    {crew.status.replace('_', ' ')}
                  </Badge>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius)] max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[var(--primary)] font-semibold text-sm">
                <Languages size={16} /> Vernacular Field-Crew Checklist
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex gap-2">
              {(
                [
                  ['en', 'English'],
                  ['hi', 'हिन्दी (Hindi)'],
                  ['gu', 'ગુજરાતી (Gujarati)'],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setLang(code)
                    setCopied(false)
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    lang === code
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                      : 'bg-[var(--background)] text-[var(--foreground)] border-[var(--border)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <pre className="whitespace-pre-wrap text-xs leading-relaxed bg-[var(--background)] border border-[var(--border)] rounded-[var(--radius)] p-4 text-[var(--foreground)] font-sans">
              {buildFieldChecklist(selectedOrder, lang)}
            </pre>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(buildFieldChecklist(selectedOrder, lang))
                  setCopied(true)
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] font-bold text-xs"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied for WhatsApp' : 'Copy for WhatsApp'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  </>
}
