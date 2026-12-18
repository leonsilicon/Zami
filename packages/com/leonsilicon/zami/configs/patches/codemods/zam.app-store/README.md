# @-/com.leonsilicon.zami.configs.patches.codemods.zam.app-store

The iOS Release web bundle runs packaged plugins and blocks external frames and plugin
bundles. It keeps ordinary Matrix links and attachments available. It hides what would
need those frames or bundles: plugin browsing, repositories and sync, game invites, Flash
embeds, widget launch messages' Open control and the composer's Add widget item, plus
link previews and the public GIF feed, along with their settings and settings-search
entries. This codemod also adds privacy and support links, an incoming-message phrase
filter, and a visible account deletion path.
