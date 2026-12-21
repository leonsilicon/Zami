# @-/com.leonsilicon.zami.configs.patches.codemods.zam.connect-at-launch

Zami's shell sends a launch's first requests to the homeserver as the page starts, before
any of the app has loaded (`launch-requests.ts` in `@-/com.leonsilicon.zami.shell`), and
hands each answer to the SDK when it asks. The one that matters most is the sync for what
changed since the app last ran, and that needs the token of the sync saved on the device,
which is inside the SDK's store: reading it there means opening the store and loading
everything it holds.

So each time the store saves, its token is written to `localStorage`
(`zami_saved_sync_token`, per account and device), which the shell can read at once. It's
the token of what was saved, taken as the save takes it: the shell's request is only used
when the SDK then asks for a sync from that same token, so a token that fell behind costs
one unused request and nothing else.

The store's saves wait for a quiet moment. A save writes everything the store holds in one
go, on the page's thread (0.1 s for 300 rooms on a desktop), and the first is due the moment
a launch has connected, just as the app is first being used. It's made once the launch is
eight seconds old and the page isn't being touched, typed in or scrolled (or at once when
the page is left), and the sync loop, which only asks for it, doesn't wait for it. A save
that's asked for outright is made at once, as before.
