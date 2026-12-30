'use client'

// Pilihan sensor print di Analisa Teknik (form Marketing, form PPIC, dan spek teknik di Prospek / Data Produk)
export type SensorValues = { sensor_gambar: boolean; mark_sensor: boolean; continues_print: boolean }
export const sensorValues = (a?: Partial<SensorValues>): SensorValues => ({ sensor_gambar: !!a?.sensor_gambar, mark_sensor: !!a?.mark_sensor, continues_print: !!a?.continues_print })

const OPTIONS: { key: keyof SensorValues; label: string; hint?: string }[] = [
  { key: 'sensor_gambar', label: 'Gambar yang bisa disensor' },
  { key: 'mark_sensor', label: 'MARK SENSOR', hint: 'ditambahkan bila tidak ada gambar yang bisa disensor' },
  { key: 'continues_print', label: 'Continues Print' },
]

export function SensorOptions({ value, onChange, disabled }: { value?: Partial<SensorValues> | null; onChange: (patch: Partial<SensorValues>) => void; disabled?: boolean }) {
  return (
    <fieldset className="pap-ta-sensor" disabled={disabled}>
      <legend>Sensor print</legend>
      {OPTIONS.map((o) => (
        <label key={o.key} className={value?.[o.key] ? 'on' : ''}>
          <input type="checkbox" checked={!!value?.[o.key]} onChange={(e) => onChange({ [o.key]: e.target.checked })} />
          <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
        </label>
      ))}
    </fieldset>
  )
}
