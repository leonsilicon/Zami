# @-/com.leonsilicon.zami.configs.patches.codemods.zam.call-audio-cleanup

Releases the Web Audio context after the last call cue or ringtone ends. On iOS, backgrounding also clears short cues whose audio clock may be frozen. Hanging up, a superseded join and an unsubscribed track pause remote audio as they detach it, so none keeps playing while the call transport disconnects.
