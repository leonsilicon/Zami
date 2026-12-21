# @-/com.leonsilicon.zami.configs.patches.codemods.zam.tab-navigation

Adds Home, Notifications, Servers, Settings and Profile to the bottom bar.
Notifications reads the newest messages available in the synced room and thread timelines,
from the rooms that have one new enough, and its tab counts the unread mentions.
The bar is hidden while the keyboard is up (the shell says so, `data-zami-keyboard`).
Servers reuses the space list (Home, Direct messages when Home is split, pinned rooms and
spaces) and its organization, creation and discovery actions; choosing any of them opens Home.
Settings and Profile reuse the existing preferences and Matrix profile editor.
