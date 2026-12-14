import { SMART_LISTS } from '../../lib/smartLists';
import { smartListPath } from '../../lib/workspacePaths';
import type { SmartCounts } from '../../hooks/useSmartLists';
import { CalendarDays } from 'lucide-react';
import { calendarPath } from '../../lib/workspacePaths';
import SidebarItem from './SidebarItem';

type Props = {
  workspaceId: string;
  counts?: SmartCounts;
  onNavigate?: () => void;
};

export default function SmartListNav({ workspaceId, counts, onNavigate }: Props) {
  return (
    <ul className="space-y-0.5">
      {SMART_LISTS.map((s) => (
        <li key={s.kind}>
          <SidebarItem
            to={smartListPath(workspaceId, s.slug)}
            icon={s.icon}
            label={s.label}
            iconClassName={s.accent}
            count={counts?.[s.countKey]}
            alert={s.kind === 'planned' && !!counts?.overdue}
            onNavigate={onNavigate}
          />
        </li>
      ))}
      <li>
        <SidebarItem
          to={calendarPath(workspaceId)}
          icon={CalendarDays}
          label="Calendario"
          iconClassName="text-teal-600"
          onNavigate={onNavigate}
        />
      </li>
    </ul>
  );
}
