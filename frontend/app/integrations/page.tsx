'use client'

import { useCallback, useEffect, useState } from 'react'
import Topbar from '../components/Topbar'
import { API_BASE } from '../../lib/api'
import {
  Check,
  Copy,
  Download,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
  X,
} from 'lucide-react'

interface DeviceRow {
  device_id: string
  organisation_id: string
  asset_id: string
  protocol: string
  status: string
  firmware_version?: string
  last_seen_at?: string | null
  created_at: string
}

interface DeviceHealth {
  total_devices: number
  active_devices: number
  offline_devices: number
  revoked_devices: number
  readings_last_24h: number
  bad_readings_last_24h: number
  hourly_rollups_total: number
  retention_days: number
  mqtt_worker_enabled: boolean
}

interface MqttStatus {
  enabled: boolean
  connected: boolean
  broker_host: string | null
  topic_filter: string
  messages_processed: number
  last_message_at: string | null
  last_error: string | null
}

interface WebhookRow {
  webhook_id: string
  name: string
  target_url: string
  events: string
  enabled: boolean | number
  created_at: string
}

interface DeliveryRow {
  delivery_id: string
  webhook_id: string
  event_type: string
  status_code: number | null
  status: string
  error: string | null
  created_at: string
}

interface AssetOption {
  asset_id: string
  asset_name: string
  asset_type: string
}

const WEBHOOK_EVENTS = [
  'alert.created',
  'alert.escalated',
  'work_order.created',
  'work_order.completed',
  'ping',
] as const

export default function IntegrationsPage() {
  const [devices, setDevices] = useState<DeviceRow[]>([])
  const [health, setHealth] = useState<DeviceHealth | null>(null)
  const [mqtt, setMqtt] = useState<MqttStatus | null>(null)
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([])
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([])
  const [assets, setAssets] = useState<AssetOption[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)

  // Register device modal
  const [showDevModal, setShowDevModal] = useState(false)
  const [devAssetId, setDevAssetId] = useState('')
  const [devProtocol, setDevProtocol] = useState<'MQTT_TLS' | 'MODBUS_TCP' | 'CSV_BATCH'>('MQTT_TLS')
  const [devFirmware, setDevFirmware] = useState('2.0.0')
  const [issuedSecret, setIssuedSecret] = useState<{ title: string; label: string; value: string; hint?: string } | null>(null)
  const [copied, setCopied] = useState(false)

  // Register webhook modal
  const [showWhModal, setShowWhModal] = useState(false)
  const [whName, setWhName] = useState('')
  const [whUrl, setWhUrl] = useState('')
  const [whEvents, setWhEvents] = useState<string[]>(['alert.created', 'work_order.completed'])

  const notify = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3800)
  }

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [devRes, healthRes, statusRes, whRes, delivRes, assetRes] = await Promise.all([
        fetch(`${API_BASE}/api/v1/devices`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/v1/devices/health`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/status`),
        fetch(`${API_BASE}/api/v1/integrations/webhooks`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/v1/integrations/webhooks/deliveries?limit=12`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/v1/assets`, { credentials: 'include' }),
      ])

      if (devRes.ok) setDevices((await devRes.json()).data || [])
      if (healthRes.ok) setHealth(await healthRes.json())
      if (statusRes.ok) {
        const sj = await statusRes.json()
        setMqtt(sj.mqtt || null)
      }
      if (whRes.ok) setWebhooks((await whRes.json()).data || [])
      if (delivRes.ok) setDeliveries((await delivRes.json()).data || [])
      if (assetRes.ok) {
        const list: AssetOption[] = (await assetRes.json()).data || []
        setAssets(list)
        if (list.length > 0) {
          setDevAssetId((prev) => prev || list.find((a) => a.asset_type === 'Transformer')?.asset_id || list[0].asset_id)
        }
      }
    } catch {
      notify('Failed to load integration status.', 'err')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!devAssetId) return
    const res = await fetch(`${API_BASE}/api/v1/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ asset_id: devAssetId, protocol: devProtocol, firmware_version: devFirmware }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Could not register device (ADMIN/OPERATOR required).', 'err')
      return
    }
    setShowDevModal(false)
    setIssuedSecret({
      title: `Device ${json.data.device_id} Registered`,
      label: 'One-Time Device Key (save now — never shown again)',
      value: json.device_key,
      hint: `Topic: gridguard/${json.data.organisation_id}/devices/${json.data.device_id}/telemetry`,
    })
    notify(`Registered ${json.data.device_id}`)
    await loadAll()
  }

  const handleRevoke = async (deviceId: string) => {
    const res = await fetch(`${API_BASE}/api/v1/devices/${deviceId}/revoke`, {
      method: 'POST',
      credentials: 'include',
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      notify(j.error || 'Revoke requires ADMIN role.', 'err')
      return
    }
    notify(`Revoked ${deviceId}`)
    await loadAll()
  }

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await fetch(`${API_BASE}/api/v1/integrations/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: whName, target_url: whUrl, events: whEvents }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Could not create webhook (HTTPS required; ADMIN role).', 'err')
      return
    }
    setShowWhModal(false)
    setWhName('')
    setWhUrl('')
    setIssuedSecret({
      title: `Webhook ${json.data.name} Created`,
      label: 'HMAC-SHA256 Signing Secret (save now)',
      value: json.signing_secret,
      hint: 'Verify header X-GridGuard-Signature: sha256=<hex> on incoming POSTs.',
    })
    notify('Webhook registered')
    await loadAll()
  }

  const handleTestWebhook = async (webhookId: string) => {
    const res = await fetch(`${API_BASE}/api/v1/integrations/webhooks/${webhookId}/test`, {
      method: 'POST',
      credentials: 'include',
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      notify(json.error || 'Ping failed (ADMIN role required).', 'err')
      return
    }
    notify(`Webhook ping: ${json.status}${json.status_code ? ` (HTTP ${json.status_code})` : ''}`, json.status === 'DELIVERED' ? 'ok' : 'err')
    await loadAll()
  }

  const handleDeleteWebhook = async (webhookId: string) => {
    const res = await fetch(`${API_BASE}/api/v1/integrations/webhooks/${webhookId}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!res.ok) {
      notify('Could not delete webhook (ADMIN role required).', 'err')
      return
    }
    notify('Webhook deleted')
    await loadAll()
  }

  const handleExport = (resource: 'assets' | 'alerts' | 'work-orders', format: 'csv' | 'json') => {
    window.open(`${API_BASE}/api/v1/integrations/export/${resource}?format=${format}`, '_blank', 'noopener,noreferrer')
    notify(`Exporting ${resource}.${format}`)
  }

  const copySecret = async () => {
    if (!issuedSecret) return
    await navigator.clipboard.writeText(issuedSecret.value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const toggleEvent = (ev: string) => {
    setWhEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]))
  }

  const parseEvents = (raw: string): string[] => {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  return (
    <main className="main-area">
      <Topbar />
      <div className="content space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              Integrations &amp; Edge Devices
            </h1>
            <p className="text-sm text-[var(--muted-foreground)] mt-0.5">
              Manage MQTT_TLS credentials, HMAC webhooks, and formula-safe CSV/JSON exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-medium bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] transition-colors"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowDevModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium text-white shadow-sm hover:opacity-95 transition-opacity"
              style={{ background: 'linear-gradient(90deg, #EA7438 0%, #D4581F 100%)' }}
            >
              <Plus size={15} /> Register Device
            </button>
          </div>
        </div>

        {/* Pipeline Health Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
            <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
              <span>MQTT Broker</span>
              <Radio size={14} className="text-[var(--primary)]" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${mqtt?.connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <span className="text-base font-semibold">{mqtt?.connected ? 'Connected' : mqtt?.enabled ? 'Reconnecting' : 'Disabled'}</span>
            </div>
            <div className="mt-1 text-xs font-mono text-[var(--muted-foreground)] truncate">
              {mqtt?.broker_host || 'No broker configured'} · {mqtt?.messages_processed ?? 0} rx
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
            <div className="text-xs text-[var(--muted-foreground)]">Registered Devices</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{health?.total_devices ?? devices.length}</div>
            <div className="mt-1 text-xs text-[var(--muted-foreground)]">
              {health?.active_devices ?? 0} active · {health?.offline_devices ?? 0} offline · {health?.revoked_devices ?? 0} revoked
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
            <div className="text-xs text-[var(--muted-foreground)]">Readings (24h)</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{health?.readings_last_24h ?? 0}</div>
            <div className="mt-1 text-xs text-[var(--muted-foreground)]">
              {health?.bad_readings_last_24h ?? 0} flagged BAD · {health?.retention_days ?? 90}d retention
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--card)] border border-[var(--border)]">
            <div className="text-xs text-[var(--muted-foreground)]">Hourly Rollups</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">{health?.hourly_rollups_total ?? 0}</div>
            <div className="mt-1 text-xs text-[var(--muted-foreground)]">Aggregated summaries</div>
          </div>
        </div>

        {/* Device Registry */}
        <section className="rounded-xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Device Registry</h2>
              <p className="text-xs text-[var(--muted-foreground)] font-mono">
                {mqtt?.topic_filter || 'gridguard/+/devices/+/telemetry'}
              </p>
            </div>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--background)] border border-[var(--border)] text-[var(--muted-foreground)]">
              {devices.length} devices
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[600px]">
              <thead className="text-xs text-[var(--muted-foreground)] bg-[var(--subtle-surface)] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Device ID</th>
                  <th className="px-4 py-2.5 font-medium">Asset</th>
                  <th className="px-4 py-2.5 font-medium">Protocol</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Last Seen</th>
                  <th className="px-4 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {devices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[var(--muted-foreground)]">
                      No edge devices registered yet. Click <strong>Register Device</strong> to issue a per-device credential.
                    </td>
                  </tr>
                ) : (
                  devices.map((d) => (
                    <tr key={d.device_id} className="hover:bg-[var(--subtle-surface)]/70">
                      <td className="px-4 py-3 font-mono text-xs font-medium">{d.device_id}</td>
                      <td className="px-4 py-3">{d.asset_id}</td>
                      <td className="px-4 py-3">
                        <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                          {d.protocol}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium border ${
                            d.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : d.status === 'OFFLINE'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--muted-foreground)]">
                        {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString('en-IN') : 'Never'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {d.status !== 'REVOKED' ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(d.device_id)}
                            className="text-xs font-medium text-red-700 hover:underline"
                          >
                            Revoke
                          </button>
                        ) : (
                          <span className="text-xs text-[var(--muted-foreground)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Webhooks + Formula-safe Exports */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.45fr_1fr] gap-4">
          <section className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Webhook size={16} className="text-[var(--primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">Outbound Webhooks (HMAC-SHA256)</h2>
                  <p className="text-xs text-[var(--muted-foreground)]">Auto-fired on alert &amp; work-order events · SSRF protected</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWhModal(true)}
                className="text-xs px-3 py-1.5 rounded-full border border-[var(--border)] hover:border-[var(--primary)] font-medium"
              >
                + Add Webhook
              </button>
            </div>

            {webhooks.length === 0 ? (
              <div className="p-5 rounded-lg bg-[var(--subtle-surface)] border border-[var(--border)] text-center text-xs text-[var(--muted-foreground)]">
                No webhooks configured yet. Add an HTTPS endpoint to stream real-time events.
              </div>
            ) : (
              <div className="space-y-2.5">
                {webhooks.map((wh) => (
                  <div
                    key={wh.webhook_id}
                    className="p-3 rounded-lg bg-[var(--subtle-surface)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{wh.name}</div>
                      <div className="text-xs font-mono text-[var(--muted-foreground)] truncate">{wh.target_url}</div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {parseEvents(wh.events).map((ev) => (
                          <span key={ev} className="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-[var(--border)]">
                            {ev}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestWebhook(wh.webhook_id)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-full border border-[var(--border)] bg-white hover:border-[var(--primary)]"
                      >
                        <Send size={11} /> Ping
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWebhook(wh.webhook_id)}
                        aria-label="Delete webhook"
                        className="p-1.5 rounded-full text-red-700 hover:bg-red-50"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {deliveries.length > 0 && (
              <div className="pt-2 border-t border-[var(--border)]">
                <div className="text-xs font-medium text-[var(--muted-foreground)] mb-2">Recent Deliveries</div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {deliveries.map((d) => (
                    <div key={d.delivery_id} className="flex items-center justify-between text-xs py-1 px-2 rounded bg-[var(--subtle-surface)]">
                      <span className="font-mono">{d.event_type}</span>
                      <span
                        className={`font-medium ${
                          d.status === 'DELIVERED' ? 'text-emerald-700' : d.status === 'BLOCKED' ? 'text-amber-700' : 'text-red-700'
                        }`}
                      >
                        {d.status}{d.status_code ? ` (${d.status_code})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Download size={16} className="text-[var(--primary)]" />
              <div>
                <h2 className="text-sm font-semibold">Formula-Safe Exports</h2>
                <p className="text-xs text-[var(--muted-foreground)]">Tenant-scoped CSV &amp; JSON downloads</p>
              </div>
            </div>
            <div className="space-y-2.5">
              {(
                [
                  ['assets', 'Assets Registry'],
                  ['alerts', 'Alerts & Escalations'],
                  ['work-orders', 'Work Orders & Feedback'],
                ] as const
              ).map(([resource, label]) => (
                <div key={resource} className="flex items-center justify-between p-3 rounded-lg border border-[var(--border)] bg-[var(--subtle-surface)]">
                  <span className="text-sm font-medium">{label}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleExport(resource, 'csv')}
                      className="text-xs px-3 py-1 rounded-full bg-white border border-[var(--border)] hover:border-[var(--primary)] font-medium"
                    >
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport(resource, 'json')}
                      className="text-xs px-3 py-1 rounded-full bg-white border border-[var(--border)] hover:border-[var(--primary)] font-medium"
                    >
                      JSON
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Register Device Modal */}
        {showDevModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleRegisterDevice} className="w-full max-w-md rounded-2xl bg-white border border-[var(--border)] p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Register Edge Device</h3>
                <button type="button" onClick={() => setShowDevModal(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-[var(--muted-foreground)]">Asset</span>
                <select
                  value={devAssetId}
                  onChange={(e) => setDevAssetId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                  required
                >
                  {assets.map((a) => (
                    <option key={a.asset_id} value={a.asset_id}>
                      {a.asset_id} · {a.asset_name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--muted-foreground)]">Protocol</span>
                  <select
                    value={devProtocol}
                    onChange={(e) => setDevProtocol(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                  >
                    <option value="MQTT_TLS">MQTT_TLS</option>
                    <option value="MODBUS_TCP">MODBUS_TCP</option>
                    <option value="CSV_BATCH">CSV_BATCH</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[var(--muted-foreground)]">Firmware</span>
                  <input
                    type="text"
                    value={devFirmware}
                    onChange={(e) => setDevFirmware(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] font-mono text-xs"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowDevModal(false)} className="px-4 py-2 rounded-full text-sm border border-[var(--border)]">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-full text-sm font-medium text-white" style={{ background: '#3B2114' }}>
                  Issue One-Time Key
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Add Webhook Modal */}
        {showWhModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleCreateWebhook} className="w-full max-w-md rounded-2xl bg-white border border-[var(--border)] p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Add Outbound Webhook</h3>
                <button type="button" onClick={() => setShowWhModal(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-[var(--muted-foreground)]">Name</span>
                <input
                  type="text"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="DISCOM SCADA Relay"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)]"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-[var(--muted-foreground)]">HTTPS Target URL</span>
                <input
                  type="url"
                  required
                  value={whUrl}
                  onChange={(e) => setWhUrl(e.target.value)}
                  placeholder="https://hooks.utility.in/gridguard"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--input)] bg-[var(--subtle-surface)] font-mono text-xs"
                />
              </label>
              <div className="space-y-1.5">
                <span className="text-xs text-[var(--muted-foreground)]">Subscribed Events</span>
                <div className="flex flex-wrap gap-1.5">
                  {WEBHOOK_EVENTS.map((ev) => (
                    <button
                      type="button"
                      key={ev}
                      onClick={() => toggleEvent(ev)}
                      className={`text-xs font-mono px-2.5 py-1 rounded-full border ${
                        whEvents.includes(ev)
                          ? 'bg-[#3B2114] text-white border-[#3B2114]'
                          : 'bg-[var(--subtle-surface)] border-[var(--border)]'
                      }`}
                    >
                      {ev}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowWhModal(false)} className="px-4 py-2 rounded-full text-sm border border-[var(--border)]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={whEvents.length === 0}
                  className="px-4 py-2 rounded-full text-sm font-medium text-white disabled:opacity-50"
                  style={{ background: '#3B2114' }}
                >
                  Create Webhook
                </button>
              </div>
            </form>
          </div>
        )}

        {/* One-time Secret Copy Modal */}
        {issuedSecret && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white border border-[var(--border)] p-5 space-y-3 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">{issuedSecret.title}</h3>
                <button type="button" onClick={() => setIssuedSecret(null)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {issuedSecret.label}
              </p>
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--subtle-surface)] border border-[var(--border)]">
                <code className="text-xs font-mono flex-1 break-all">{issuedSecret.value}</code>
                <button
                  type="button"
                  onClick={() => void copySecret()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-white shrink-0"
                  style={{ background: '#3B2114' }}
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              {issuedSecret.hint && <p className="text-xs font-mono text-[var(--muted-foreground)] break-all">{issuedSecret.hint}</p>}
              <div className="flex justify-end pt-1">
                <button type="button" onClick={() => setIssuedSecret(null)} className="px-4 py-2 rounded-full text-sm font-medium border border-[var(--border)]">
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl text-sm font-medium text-white shadow-lg ${
              toast.type === 'err' ? 'bg-red-700' : 'bg-[#3B2114]'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    </main>
  )
}
