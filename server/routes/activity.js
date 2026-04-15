// Activity feed routes — paginated cross-project event stream from audit_log.
// Powers /activity page (07e) and (Phase B) the Dex HQ Activity tab.

import * as activityFeedService from '../services/activityFeedService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Paginated activity feed.
  // Pagination cursor: ?before=ISO returns rows older than the cursor.
  // Polling cursor:    ?since=ISO  returns rows newer than the cursor (small).
  router.get('/api/activity/feed', (req, res) => {
    const data = activityFeedService.getActivityFeed(req.query)
    res.json(200, data)
  })
}
