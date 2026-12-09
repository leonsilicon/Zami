# @-/com.leonsilicon.zami.configs.patches.codemods.zam.defer-replay-crypto

A launch replays the sync saved on the device before it takes anything new from the server.
For an account whose rooms are encrypted (every bridged room, on Beeper), that replay was
most of the wait behind "Reconnecting…": measured with 300 encrypted rooms of 20 messages,
26 s on a desktop before this, and 11 s with only the other launch fixes.

For each encrypted room in the saved sync, the SDK waited for the crypto store to take the
room's settings again, one room after the other (they have been there since the room's
encryption event first arrived). And it queued every saved message for decryption on the
way, thousands of calls into the same store, which the replay and then the first new sync
waited behind.

While the saved sync replays, neither is done:

- A room's settings are applied after the replay: the open room's at once, the others in
  the background, and at once for a room that's about to be sent to (`encryptEvent` waits
  for its room's).
- Of the saved messages, only what shows without opening a room is decrypted: the open
  room's, each room's unread ones (their text decides counts and highlights), its newest
  for the preview, and each thread's newest. The rest decrypt as they are shown
  (`decryptForDisplay`), which is how Zam already works with sliding sync.
- The open room's are decrypted as the replay ends. The other rooms' follow the first new
  sync, a few at a time and the newest first, so they don't hold up that sync in the crypto
  store or the app on the main thread.

Anything the app itself asks to decrypt meanwhile (a saved room's messages, say) is decrypted
as soon as the replay ends, and state events are decrypted as they come, since the replay
waits for those. A first sync with nothing saved, and every sync after the replay, are as
upstream has them.

## In slices that give way

Replayed in one go, the saved sync held the page's one thread from the moment the app was
drawn until every room was in: 0.4 to 0.5 s for 300 encrypted rooms on a desktop, 2.4 s at
a quarter of its speed (about a phone's), and longer with more rooms. The app was on
screen all that time and took no tap, no key and no frame. Then the saved rooms' messages
were decrypted 24 at a time, back to back, for seconds more.

- The SDK is handed the saved sync a few rooms at a time (its `processSyncResponse`, once
  for each slice): the room the app opens on first, with what isn't a room's, then as many
  rooms as fit in 12 ms, one slice in each frame the page draws. Between slices the page
  takes what it's asked to do, and while it's being touched, typed in or scrolled the
  replay waits (up to 100 ms each time: the app is "Reconnecting…" until it's over). The
  scheduling is `turns.ts` in `@-/com.leonsilicon.zami.plugins`.
- The store's own backend hands out the saved sync uncopied, and each room is copied as
  its slice comes, instead of all of them before the first.
- A sync from the server that brings more than a few rooms (the first after a while away,
  or a first sync) is taken in the same slices. What isn't a room's goes first, in one
  piece: the keys sent to this device, which the rooms' messages are read with.
- While the replay goes on, the app is told of the rooms it has brought in a few times a
  second, not for every slice: each time, it rebuilds its lists and every row looks at what
  changed, which took as much of the thread as the replay itself.
- What the app asks to decrypt for what it's about to show (`decryptForDisplay`: a room
  opened in the middle of the replay) is decrypted at once. What the SDK asks for during
  the replay still waits for its end, all of it: its poll handling asks for every saved
  message, a few microtasks apart, and most of those requests used to arrive after the
  replay had ended and were decrypted (3,700 messages where 1,000 were meant to be).
- The other rooms' unread messages and previews are decrypted in the background: as many
  as fit in 8 ms in each frame, and none while the page is being used.
- Decrypting the saved room list's stand-ins (`zam.warm-room-startup`) waits for the replay
  to end: the SDK has those rooms by then.

`isSavedSyncReplaying()` tells Zami's launch frame that the room under it is still its
saved stand-in.

Measured on a desktop, with 300 encrypted rooms (9,000 saved events, 60 rooms unread) and
400 new messages waiting on the server, as the longest a key event waited for the page's
thread during a launch: 544 ms before, 143 to 209 ms after (what's left is the app's first
render). At a quarter of the speed: 2.4 s, then 0.9 s more when the new messages came in,
before; 0.84 s after. The saved sync is in later (6.0 s instead of 3.1 s at a quarter of
the speed, the same at full speed): it shares the thread with the app, which is in use
from 3.4 s instead of 4.2 s.
