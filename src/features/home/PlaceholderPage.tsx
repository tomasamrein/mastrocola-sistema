import { Icon, type IconName } from '@/ui/icons'

export function PlaceholderPage({ icon, title, stage, text }: { icon: IconName; title: string; stage: string; text: string }) {
  return (
    <div className="page in">
      <div className="card">
        <div className="empty">
          <span className="av" style={{ margin: '0 auto 10px' }}><Icon name={icon} /></span>
          <b>{title}</b>
          {text}
          <div style={{ marginTop: 10 }}><span className="badge b-mute">{stage}</span></div>
        </div>
      </div>
    </div>
  )
}
