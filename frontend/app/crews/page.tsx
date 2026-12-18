'use client'
import { API_BASE } from '../../lib/api'

import { useEffect, useState } from 'react'
import { Users, Menu, Bell, Database, CheckCircle, Clock, MapPin, Truck } from 'lucide-react'
import Topbar from '../components/Topbar'

export default function CrewsPage() {
  const [loading, setLoading] = useState(true)
  const [crews, setCrews] = useState<any[]>([])

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch(`${API_BASE}/api/crews`, { credentials: 'include' }).then(r => r.json())
        setCrews(res.data || [])
      } catch (err) {
        console.error('Error fetching crews', err)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [])

  if (loading) return <div className="flex items-center justify-center h-screen w-full"><div className="pulse-dot w-6 h-6" /></div>

  return <>
    <main className="main-area">
      <Topbar />

      <div className="content">
        <div className="page-heading">
          <div>
            <div className="breadcrumb">OPERATIONS / <span>FIELD CREWS</span></div>
            <h1>Crew Dispatch</h1>
            <p>Live status and geographic locations of all field operations teams.</p>
          </div>
        </div>

        <section className="panel mt-6">
          <div className="panel-head">
            <div>
              <div className="eyebrow">CREW DIRECTORY</div>
              <h2>{crews.length} Active Crews</h2>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
            {crews.map((crew) => (
              <div key={crew.crew_id} className="p-4 bg-[var(--background)] rounded border border-[var(--border)] flex flex-col">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="font-bold flex items-center gap-2"><Truck size={16} className="text-[var(--primary)]" /> {crew.crew_id}</h3>
                  <span className={`text-xs px-2 py-1 rounded border ${crew.status === 'AVAILABLE' ? 'border-[var(--green-border)] text-[var(--green)] bg-[var(--green-bg)]' : 'border-[var(--blue-border)] text-[var(--blue)] bg-[var(--blue-bg)]'}`}>
                    {crew.status}
                  </span>
                </div>
                <div className="text-sm text-[var(--foreground)]">
                  <div className="flex items-center gap-2 mb-1"><MapPin size={14} className="text-[var(--muted-foreground)]" /> Current Zone: <strong>{crew.current_zone}</strong></div>
                  <div className="mt-4 pt-3 border-t border-[var(--border)] text-xs text-[var(--muted-foreground)] flex justify-between">
                    <span>Active Shift</span>
                    <span>Lat: {crew.base_latitude?.toFixed(4) || 'N/A'} / Lon: {crew.base_longitude?.toFixed(4) || 'N/A'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  </>
}
