# @-/com.leonsilicon.zami.configs.patches.codemods.zam.send-before-sync

At launch Zam shows rooms from its saved room list before sync has delivered them. Its
composer queues text in the outbox until sync has delivered the room and its state.

- The outbox is kept in `localStorage` per account, so a message survives the page being
  reloaded or the web process being killed before it was sent. An item's id is its
  transaction id, so a send that reached the server but wasn't acknowledged isn't repeated.
  When a session expires and another account signs in on the same page, the outbox becomes
  that account's: the first one's messages wait, saved, until it signs in again.
- Direct SDK sends to a cached room wait in `client.sendEvent` for room state so the SDK
  can encrypt them. They fail after a minute.
