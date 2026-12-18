# provsheet-11455: the Add a provider sheet keeps the phone rules Settings has (#11455)

Finished means: on a phone (max-width 40rem), every field in #acct-add-dialog is at least 16px text (iOS does not zoom on focus) and every button, menu and the key field's Show is at least 44px tall, in every flow of the sheet; desktop is unchanged.

- web/index.html: inside the existing @media (max-width: 40rem) block, beside the #panel-settings 16px rule, the same rules for #acct-add-dialog (fields 16px and 44px, .btn and .pcombo-trigger 44px, .linkish 44x44). The hidden native select (.pcombo-src) is excluded, since a min-height would undo its 1px clip.
- docs/browser-checks/mobile-shots.js: two screens, provsheet-11455-menu and provsheet-11455-apikey.

Measured: the phone audit on menu, API key (Grok) and Qwen shows no tap target under 44 and no field under 16px except the hidden 1x1 native select.
