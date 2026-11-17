import { useState } from 'react'

export default function InlineNumber({ value, onSave, places = 2, prefix = '$' }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!editing) {
    return (
      <button type="button" className="inline-edit" title="Click to edit"
              onClick={() => { setDraft(String(value ?? 0)); setError(''); setEditing(true) }}>
        {prefix}{Number(value || 0).toFixed(places)}
      </button>
    )
  }

  const commit = async () => {
    const num = Number(draft)
    if (!Number.isFinite(num)) {
      setError('Not a number')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave(num)
      setEditing(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <span className="inline-edit-wrap">
      <input
        autoFocus
        type="number" step="0.01" min="0"
        className="inline-edit-input"
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit() }
          if (e.key === 'Escape') setEditing(false)
        }}
      />
      {error && <span className="inline-edit-error" title={error}>!</span>}
    </span>
  )
}
