# Push payload v2

One contract for every push (FCM web, Android, Huawei). All values are strings. The service worker
(`src/wtf-pos/public/firebase-messaging-sw.js`) and the app (`push-notification.service.ts`) read only these keys.

| Key | Meaning |
| --- | --- |
| `type` | Routing family: `notification`, `online_order`, `order_message`, `order_ready`, `stock_alert` |
| `kind` | Notification kind (bell row kind), when `type` is `notification` |
| `path` | App path to open. Must start with a single `/`. Anything else (`//host`, `https:`, backslashes, control characters) opens the orders list |
| `subjectId` | Id of the thing the row is about (order, request, item) |
| `branchId` | Branch the record belongs to. The app switches to it before opening `path` unless All branches is on |
| `orderId`, `orderNumber`, `tag`, `chat`, `requestId`, `status` | Order extras, unchanged |
| `brandVersion` | Reserved for white labeling (not sent yet) |

Rules for features that extend the payload (branch awareness, white labeling): add keys here first, keep old keys working,
and never build a URL from payload text without `safeAppPath` (TypeScript) or the same function in the worker.
