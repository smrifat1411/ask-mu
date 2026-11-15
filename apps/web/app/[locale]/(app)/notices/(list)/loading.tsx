import { NoticeHub } from '../_components/notice-hub';
import { parseNoticeFilters } from '../_lib/notice-filters';

// The way in: the hub with its reads absent. In a route group, so it covers this list
// alone: /notices/[id] answers 404 for a missing notice, and a fallback would stream first.
export default function NoticesLoading() {
  return <NoticeHub filters={parseNoticeFilters({})} waiting />;
}
