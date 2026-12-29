import { approvalActions } from './approvals';
import { backupActions } from './backup';
import { calendarActions } from './calendar';
import { contentActions } from './content';
import { demoActions } from './demo';
import { designActions } from './design';
import { legalActions } from './legal';
import { officeActions } from './office';
import { peopleActions } from './people';
import { planActions } from './plans';
import { podcastActions } from './podcast';
import { resourceActions } from './resources';
import { siteActions } from './site';
import { supportActions } from './support';
import { taskActions } from './tasks';
import { makeKit } from './kit';
import type { Store } from '../store';

/** All state-changing operations. Every one re-checks permissions; the UI is never the only gate. */
export function makeActions(st: Store) {
  const kit = makeKit(st);
  const approvals = approvalActions(kit);
  const tasks = taskActions(kit);
  return {
    approvals, tasks, ...peopleActions(kit), ...planActions(kit, { approvals, tasks }), ...contentActions(kit, { approvals }), ...officeActions(kit), ...resourceActions(kit, { approvals }),
    podcast: podcastActions(kit, { approvals }), calendar: calendarActions(kit, { approvals, tasks }), site: siteActions(kit), legal: legalActions(kit), support: supportActions(kit), backup: backupActions(kit), design: designActions(kit), demo: demoActions(kit),
  };
}
export type Actions = ReturnType<typeof makeActions>;
