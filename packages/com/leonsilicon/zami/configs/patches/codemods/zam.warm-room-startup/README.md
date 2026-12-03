# @-/com.leonsilicon.zami.configs.patches.codemods.zam.warm-room-startup

A restored Matrix session reads its existing per-device room snapshot while
opening the SDK store and crypto. It shows the saved room list while sync
reconnects, and builds older cached timeline events when their room is opened.
The SDK's older cache can fill in live room objects during startup. The room
list snapshot stays available until the first live sync.

Loading the saved sync doesn't wait for the network: the homeserver's `/versions` answer
from the last launch stands in for this one's while the SDK starts. The shell is drawn
first, in a turn of its own, and the SDK starts on the saved sync in the next: it replays
in slices that give way to the page (`zam.defer-replay-crypto`), and what the server has
since follows it without another wait (`zam.connect-at-launch`). Decrypting the saved
rooms waits for the paint, for Zami's launch frame to hand over to the app and for the
replay to end, and it skips the rooms the SDK has by then.
