# Changelog

## [1.4.1](https://github.com/emdgroup/maestro/compare/v1.4.0...v1.4.1) (2027-01-02)


### Bug Fixes

* **ssh:** build the russh client config from its default ([#752](https://github.com/emdgroup/maestro/issues/752)) ([254e8bd](https://github.com/emdgroup/maestro/commit/254e8bdc762b7ae941cd30b60c05445cf92ac5ff))

## [1.4.0](https://github.com/emdgroup/maestro/compare/v1.3.2...v1.4.0) (2026-12-29)


### Features

* **server:** refresh the ACP agent registry daily without a release ([#743](https://github.com/emdgroup/maestro/issues/743)) ([1fea82e](https://github.com/emdgroup/maestro/commit/1fea82ec00f303a4e4dd22e74edd5db16942bcd5))


### Bug Fixes

* **execution:** open the side panel over the session in narrow windows ([#745](https://github.com/emdgroup/maestro/issues/745)) ([2330c38](https://github.com/emdgroup/maestro/commit/2330c381b73e92e9f23adadcabaa297b02a883f0))

## [1.3.2](https://github.com/emdgroup/maestro/compare/v1.3.1...v1.3.2) (2026-12-28)


### Bug Fixes

* **settings:** rename the project Appearance page to Preferences ([8a7760f](https://github.com/emdgroup/maestro/commit/8a7760f4188ff68a8954fe3e4a1ac7b5246865a8))

## [1.3.1](https://github.com/emdgroup/maestro/compare/v1.3.0...v1.3.1) (2026-12-26)


### Bug Fixes

* **activity:** show tool result images and stop rows expanding onto nothing ([c0bbe64](https://github.com/emdgroup/maestro/commit/c0bbe647a24ee3c13793532e58a382f27bcb3d33))
* **agents:** stop selecting a bot's session when another session closes ([e5bcbda](https://github.com/emdgroup/maestro/commit/e5bcbda5f36eb711a6898e2c5b15bb55c98985da))
* **server:** resume a session whose self-started turn hit the usage limit ([160aaad](https://github.com/emdgroup/maestro/commit/160aaadbfc7cee56c21f44935f8c18a778d84ad3))

## [1.3.0](https://github.com/emdgroup/maestro/compare/v1.2.0...v1.3.0) (2026-12-26)


### Features

* **bots:** let an agent create, read, change and delete bots ([96494d0](https://github.com/emdgroup/maestro/commit/96494d0e182eb0950e2184ea3c4de6179410ab98))

## [1.2.0](https://github.com/emdgroup/maestro/compare/v1.1.0...v1.2.0) (2026-12-24)


### Features

* **agents:** set up an agent in one bar ([#729](https://github.com/emdgroup/maestro/issues/729)) ([f8b998f](https://github.com/emdgroup/maestro/commit/f8b998f689c1bd1ee3344ccb09e76e48b4e0c92f))


### Bug Fixes

* **canvas:** send the current theme to canvases, not the previous one ([#728](https://github.com/emdgroup/maestro/issues/728)) ([173c4aa](https://github.com/emdgroup/maestro/commit/173c4aaf18622ed05a59e379ffb870488be7448f))
* **execution:** stop bold terminal text mixing two fonts ([#725](https://github.com/emdgroup/maestro/issues/725)) ([5d4930a](https://github.com/emdgroup/maestro/commit/5d4930ad9496651817ca1da7cf7e143520accd18))
* keep development builds off the installed app's data ([#723](https://github.com/emdgroup/maestro/issues/723)) ([242ab05](https://github.com/emdgroup/maestro/commit/242ab05e65ca5699aa01087e28f0ade0add057c8))
* reset connection health and dialog state when their subject changes ([#730](https://github.com/emdgroup/maestro/issues/730)) ([7330b9b](https://github.com/emdgroup/maestro/commit/7330b9b4f718a61b8dcddc44d3d9205f8c71ada0))

## [1.1.0](https://github.com/emdgroup/maestro/compare/v1.0.1...v1.1.0) (2026-12-23)


### Features

* **acp:** resume sessions a usage limit stopped once it resets ([bc0bafd](https://github.com/emdgroup/maestro/commit/bc0bafd684fa3a7977551e5c98e548b6c8b5a259))


### Bug Fixes

* **execution:** hide the Changes card for sessions in a non-git project ([#709](https://github.com/emdgroup/maestro/issues/709)) ([0e3dbb9](https://github.com/emdgroup/maestro/commit/0e3dbb95404836b5345fc6d57ef1c3c85f0142a7))
* **execution:** slide the side panel open instead of growing into a gap ([#696](https://github.com/emdgroup/maestro/issues/696)) ([bfb7594](https://github.com/emdgroup/maestro/commit/bfb75940e25885b0686f22f0bdbb9ca167ed7be9))
* **execution:** start terminal sessions by path in the new session dialog ([#701](https://github.com/emdgroup/maestro/issues/701)) ([3e499e3](https://github.com/emdgroup/maestro/commit/3e499e36e533aa103abb02265f104092f2435d5f))
* **files:** keep the open file's folders accented and add a reveal button ([#698](https://github.com/emdgroup/maestro/issues/698)) ([c38f5bf](https://github.com/emdgroup/maestro/commit/c38f5bfcd919427dd808f510ac7a1b24662c6214))
* **ssh:** port SshAuthMethod's ToSql to rusqlite 0.44 ([#710](https://github.com/emdgroup/maestro/issues/710)) ([049099e](https://github.com/emdgroup/maestro/commit/049099e72398d993cd35a6e5612464e65ad089bb))

## [1.0.1](https://github.com/emdgroup/maestro/compare/v1.0.0...v1.0.1) (2026-12-11)


### Bug Fixes

* **execution:** reopen the side panel after the window was resized ([#694](https://github.com/emdgroup/maestro/issues/694)) ([8631795](https://github.com/emdgroup/maestro/commit/8631795af2e875ebf8dbfb3eccc23396cd9d92e1))
* **integration:** keep Azure DevOps cloud requests on HTTPS ([1cc42f0](https://github.com/emdgroup/maestro/commit/1cc42f03aedf7b5a1b00e255085aacab523f0163))

## [1.0.0](https://github.com/emdgroup/maestro/compare/v0.49.0...v1.0.0) (2026-12-09)


### Features

* **acp:** read agent sign-in state from ACP auth/status ([469a5dd](https://github.com/emdgroup/maestro/commit/469a5dd23f141a723f5d6876230c8dca8a250b9b))
* **agents:** replace the empty Agents pane with a launcher ([5392cb4](https://github.com/emdgroup/maestro/commit/5392cb4e8b1029deeca1c379e644acac569cc073))
* **settings:** sign in to an agent from Settings ([469a5dd](https://github.com/emdgroup/maestro/commit/469a5dd23f141a723f5d6876230c8dca8a250b9b))
* **tasks:** start tasks on their own once the agent is signed in ([469a5dd](https://github.com/emdgroup/maestro/commit/469a5dd23f141a723f5d6876230c8dca8a250b9b))


### Bug Fixes

* **agents:** open a returning session at its last prompt ([5392cb4](https://github.com/emdgroup/maestro/commit/5392cb4e8b1029deeca1c379e644acac569cc073))
* **agents:** select the first session when the list is loaded at mount ([5392cb4](https://github.com/emdgroup/maestro/commit/5392cb4e8b1029deeca1c379e644acac569cc073))
* **files:** list workspace files breadth first for the filter ([14f7f8a](https://github.com/emdgroup/maestro/commit/14f7f8aec0a66253f36dea28f63949148cd837a4))
* **home:** keep the connection menu on panels that are not connected ([14f7f8a](https://github.com/emdgroup/maestro/commit/14f7f8aec0a66253f36dea28f63949148cd837a4))
* **settings:** show a URL mode id by its last segment in profile summaries ([14f7f8a](https://github.com/emdgroup/maestro/commit/14f7f8aec0a66253f36dea28f63949148cd837a4))
* **ssh:** prime Windows remote shells with pushd and cls ([de4e45d](https://github.com/emdgroup/maestro/commit/de4e45d380b887490b926931ed3d1a51992a0158))
* **ssh:** probe liveness with a keepalive ping instead of a channel ([14f7f8a](https://github.com/emdgroup/maestro/commit/14f7f8aec0a66253f36dea28f63949148cd837a4))
* **ssh:** recover connections that drop while idle ([14f7f8a](https://github.com/emdgroup/maestro/commit/14f7f8aec0a66253f36dea28f63949148cd837a4))
* **terminal:** open a session's side-panel terminal in the session directory ([de4e45d](https://github.com/emdgroup/maestro/commit/de4e45d380b887490b926931ed3d1a51992a0158))


### Miscellaneous Chores

* release 1.0.0 ([e5ac1dd](https://github.com/emdgroup/maestro/commit/e5ac1dd4031dc16706ee76b3d380c8385af7dd1b))

## [0.49.0](https://github.com/emdgroup/maestro/compare/v0.48.0...v0.49.0) (2026-11-24)


### Features

* **activity:** show a subagent's checklist on its card via ACP plan operations ([4d4c81c](https://github.com/emdgroup/maestro/commit/4d4c81c23bb53d89e5b995ff09cb227c94ad2900))
* **activity:** show an agent's Markdown plan in the Plan tab ([4d4c81c](https://github.com/emdgroup/maestro/commit/4d4c81c23bb53d89e5b995ff09cb227c94ad2900))
* add a save-as-prompt action to user messages in sessions ([776cf7c](https://github.com/emdgroup/maestro/commit/776cf7c3a8cf3b6595e22717078aa76d96287476))
* adopt native ACP subagent sessions ([47aaa89](https://github.com/emdgroup/maestro/commit/47aaa89bbd4c82506f60b7a840efa5cf0fa76e77))
* show boolean config options as a switch ([47aaa89](https://github.com/emdgroup/maestro/commit/47aaa89bbd4c82506f60b7a840efa5cf0fa76e77))


### Bug Fixes

* **acp:** offer sign-in when an agent refuses a session at spawn ([7eb1e3c](https://github.com/emdgroup/maestro/commit/7eb1e3cd9743bc8756bb0b6335018fa8cb7b11b0))
* **agents:** detect GitHub Copilot CLI by its copilot binary ([7eb1e3c](https://github.com/emdgroup/maestro/commit/7eb1e3cd9743bc8756bb0b6335018fa8cb7b11b0))
* **agents:** detect Qwen Code by its qwen binary ([7eb1e3c](https://github.com/emdgroup/maestro/commit/7eb1e3cd9743bc8756bb0b6335018fa8cb7b11b0))
* queue concurrent permission and elicitation requests ([47aaa89](https://github.com/emdgroup/maestro/commit/47aaa89bbd4c82506f60b7a840efa5cf0fa76e77))
* **ui:** draw the Copilot icon in the theme's text color ([7eb1e3c](https://github.com/emdgroup/maestro/commit/7eb1e3cd9743bc8756bb0b6335018fa8cb7b11b0))

## [0.48.0](https://github.com/emdgroup/maestro/compare/v0.47.0...v0.48.0) (2026-11-19)


### Features

* **agents:** animate maximizing and restoring the side panel ([edf5258](https://github.com/emdgroup/maestro/commit/edf52587f5e8e4f761d18405eabb64724283d772))
* **compose-bar:** add a + menu for attaching files and inserting saved prompts ([2350b6a](https://github.com/emdgroup/maestro/commit/2350b6ade9561389ec546056d0d34a573ae3e9ba))
* **files:** list a remote Windows host's drives in the directory picker ([a609494](https://github.com/emdgroup/maestro/commit/a609494ae8c462dd9b11f7061c31955316404027))
* **files:** serve file operations from maestro-server on every connection ([a609494](https://github.com/emdgroup/maestro/commit/a609494ae8c462dd9b11f7061c31955316404027))
* **home:** add a Browse button to the clone target folder ([7663898](https://github.com/emdgroup/maestro/commit/7663898e76037bb8dd3784e18603d05b86f1ad6e))


### Bug Fixes

* **agents:** hold terminal and files session panes off the window edge ([edf5258](https://github.com/emdgroup/maestro/commit/edf52587f5e8e4f761d18405eabb64724283d772))
* **agents:** line a maximized side panel up with the agent pane ([edf5258](https://github.com/emdgroup/maestro/commit/edf52587f5e8e4f761d18405eabb64724283d772))
* **deps:** update agent-client-protocol to 5.4.0 so invalid UTF-8 from an agent no longer drops its sessions ([8e81c1c](https://github.com/emdgroup/maestro/commit/8e81c1c8fdef5c8f8a77aacdf7f48b7ae0e784c5))
* **files:** accent every folder above the open file in the files tree ([edf5258](https://github.com/emdgroup/maestro/commit/edf52587f5e8e4f761d18405eabb64724283d772))
* **home:** restore SSH setup instructions and the password eye toggles, and move the SSH sign-in modal onto the Home style ([58c1f6e](https://github.com/emdgroup/maestro/commit/58c1f6ed5f976c3aae167e9e73f178e996a7f8a7))
* **home:** use the app Checkbox for the keychain option on SSH password sign-in ([b8a2a45](https://github.com/emdgroup/maestro/commit/b8a2a4577e9814d7f64cae1c2e58cc8a5aa8cd05))
* open file links at the line cited in the link text ([9a528b3](https://github.com/emdgroup/maestro/commit/9a528b35910da5077d8eb0a008c88f52ab1a8ffc))
* **sessions:** attach a project's sessions before warming its default agent ([499273e](https://github.com/emdgroup/maestro/commit/499273e8b009a345b9998277d0cfc07495f851ad))
* **sessions:** keep a project's sessions while it is closed ([499273e](https://github.com/emdgroup/maestro/commit/499273e8b009a345b9998277d0cfc07495f851ad))
* **ssh:** deploy and attach maestro-server on native Windows hosts ([a609494](https://github.com/emdgroup/maestro/commit/a609494ae8c462dd9b11f7061c31955316404027))
* **worktrees:** hide the empty-state message when only the repository checkout is listed ([d7862d9](https://github.com/emdgroup/maestro/commit/d7862d9f2dfd7b469ac8188a56a74a91b0613fd4))

## [0.47.0](https://github.com/emdgroup/maestro/compare/v0.46.0...v0.47.0) (2026-11-13)


### Features

* **agents:** organize the session list by origin, with your own sessions first ([9fedbcf](https://github.com/emdgroup/maestro/commit/9fedbcf191a26e881f0de16aaf70f606923f97fb))
* **home:** warn about missing tools instead of stopping the connect ([88f81f3](https://github.com/emdgroup/maestro/commit/88f81f3341d4a74014f4e46586f5f9f3497bb16f))


### Bug Fixes

* **server:** skip the extensionless npx script on Windows ([88f81f3](https://github.com/emdgroup/maestro/commit/88f81f3341d4a74014f4e46586f5f9f3497bb16f))

## [0.46.0](https://github.com/emdgroup/maestro/compare/v0.45.2...v0.46.0) (2026-11-06)


### Features

* **board:** separate queue controls from filters in the board header ([7c3025c](https://github.com/emdgroup/maestro/commit/7c3025ccdcdd043c1caba33ce0cd3b9a6e48c56c))
* **board:** show picked filter values and use the accent for Auto-run ([7c3025c](https://github.com/emdgroup/maestro/commit/7c3025ccdcdd043c1caba33ce0cd3b9a6e48c56c))
* **ssh:** verify host keys by trust on first use ([#612](https://github.com/emdgroup/maestro/issues/612)) ([0ca24cc](https://github.com/emdgroup/maestro/commit/0ca24cc64e9fb609d7fec3110608027769a054ea))


### Bug Fixes

* pause animations while the window is minimized or covered ([669321d](https://github.com/emdgroup/maestro/commit/669321dcf1f41a175c72384fd42f7d4cab1f37af))
* step the bubble field at 30 Hz instead of the monitor's rate ([669321d](https://github.com/emdgroup/maestro/commit/669321dcf1f41a175c72384fd42f7d4cab1f37af))

## [0.45.2](https://github.com/emdgroup/maestro/compare/v0.45.1...v0.45.2) (2026-11-05)


### Bug Fixes

* **deps:** align @tauri-apps/plugin-notification with its 2.8.0 crate ([5c8a7ff](https://github.com/emdgroup/maestro/commit/5c8a7ff5282ca0105a46da8d9f31b12b916b4ae5))

## [0.45.1](https://github.com/emdgroup/maestro/compare/v0.45.0...v0.45.1) (2026-11-05)


### Bug Fixes

* **collections:** suggest tags in the app's own popup, not a datalist ([d354d53](https://github.com/emdgroup/maestro/commit/d354d539fca0f32f9b3029816991aabdef576f95))
* **files:** drop the tint from the folder holding the open file ([d354d53](https://github.com/emdgroup/maestro/commit/d354d539fca0f32f9b3029816991aabdef576f95))

## [0.45.0](https://github.com/emdgroup/maestro/compare/v0.44.0...v0.45.0) (2026-11-04)


### Features

* **files:** flash the cited line or range when a #L link opens ([1a8cbbf](https://github.com/emdgroup/maestro/commit/1a8cbbfe13e3fba06a52ad437e6121e96ced4261))
* **files:** keyboard shortcuts for the file tabs and the editor (Ctrl+E, Esc, Ctrl+O, Ctrl+W) ([e257d47](https://github.com/emdgroup/maestro/commit/e257d4743f1c70aba6717f463273fe81ad9d27f0))
* **files:** make the side panel's Files tab a single tab that chat file links open into ([e257d47](https://github.com/emdgroup/maestro/commit/e257d4743f1c70aba6717f463273fe81ad9d27f0))
* **files:** open files in tabs, with a two-sided split and drafts kept across both ([e257d47](https://github.com/emdgroup/maestro/commit/e257d4743f1c70aba6717f463273fe81ad9d27f0))
* **kanban:** sweep pull requests every minute while the board has focus, and at once on returning to it ([62071e6](https://github.com/emdgroup/maestro/commit/62071e621a28bdf30de6fd2f1ce3dc02735a534f))
* **sessions:** move Terminal and Files out of the agent grid ([f9af612](https://github.com/emdgroup/maestro/commit/f9af612830bbcbbe3bcb326b69b514ba57689dc2))


### Bug Fixes

* **annotations:** clear a session's notes when it closes ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **auth:** stop the sign-in modal leaking its event listener ([7a2554f](https://github.com/emdgroup/maestro/commit/7a2554fc1c4729d8ea4c1088bbbec3a02eb7f740))
* **file-picker:** stop listing local folders while browsing WSL or Docker ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **files:** open #L line links from agent replies at the cited line ([1a8cbbf](https://github.com/emdgroup/maestro/commit/1a8cbbfe13e3fba06a52ad437e6121e96ced4261))
* **paths:** match projects on network shares to their daemon updates ([bae39c8](https://github.com/emdgroup/maestro/commit/bae39c86ac8dbfb380fd5e4672508875830f0cd3))
* **projects:** refresh Home after creating or cloning a project ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **projects:** show an error when creating a project fails ([7a2554f](https://github.com/emdgroup/maestro/commit/7a2554fc1c4729d8ea4c1088bbbec3a02eb7f740))
* **server:** close idle sessions the way Cancel does ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **server:** keep the daemon running when a reply cannot be encoded ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **server:** read the rest of settings.json past a bad workspace mode ([bae39c8](https://github.com/emdgroup/maestro/commit/bae39c86ac8dbfb380fd5e4672508875830f0cd3))
* **shortcuts:** leave keys alone that no view handles ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))
* **ui:** tint the answered question card header in the session stream ([f2a8bef](https://github.com/emdgroup/maestro/commit/f2a8bef00d58e445fe8675a50088f46252c74bf9))
* **worktrees:** keep detached worktrees that hold unique commits ([d503c0c](https://github.com/emdgroup/maestro/commit/d503c0c322a4f7da42ce5191877c6aaa698be965))

## [0.44.0](https://github.com/emdgroup/maestro/compare/v0.43.1...v0.44.0) (2026-11-02)


### Features

* **agents:** add a Files session for browsing a checkout on its own ([df535b7](https://github.com/emdgroup/maestro/commit/df535b7939247fb03ed8a207e2e2396aaa9117c3))
* animate cards moving on the board and into the task dialog ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* animate list rows, file tree folders, pills, ticks and the Usage total ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* animate the favorite star, Usage bars and the theme toggle ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* animate the remaining expand and collapse sections ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* copy a prompt on click and drag it on a long press ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* make the accent the primary colour ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* open tool call rows by height so the stream below does not jump ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* play the change between Send and Stop ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* put tooltips and toasts on the app's glass ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* slide the active indicator on the filter, tabs and Collections nav ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* slide the thumb of every segmented switch ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))


### Bug Fixes

* do not offer Execute on a queued loop with unsaved edits ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* do not replay the swap when a dragged card is dropped ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* keep the session panel in place when switching to a terminal ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* match ScrollArea's scrollbar to the app's and clear it in History ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* match the compose bar dropdown hover to the other dropdowns ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* remove the line around a file card's corners ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* seat task cards on the column surface until hovered ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* separate the session history sections with space, not lines ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* show the selected option in the compose bar dropdowns ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))
* spread the theme change over the whole window ([7ad6b3a](https://github.com/emdgroup/maestro/commit/7ad6b3a97b214778964d3a4f86a500ad99b6070f))

## [0.43.1](https://github.com/emdgroup/maestro/compare/v0.43.0...v0.43.1) (2026-10-30)


### Bug Fixes

* edge the settings well in the accent like the main tabs ([1abc0fa](https://github.com/emdgroup/maestro/commit/1abc0fa47e7616f4fea503d0483225e694f816a8))
* make the custom scrollbar apply and tint it with the accent ([1abc0fa](https://github.com/emdgroup/maestro/commit/1abc0fa47e7616f4fea503d0483225e694f816a8))
* move the settings panels onto glass tiles ([1abc0fa](https://github.com/emdgroup/maestro/commit/1abc0fa47e7616f4fea503d0483225e694f816a8))

## [0.43.0](https://github.com/emdgroup/maestro/compare/v0.42.0...v0.43.0) (2026-10-30)


### Features

* finish the glass style migration in the session view ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give the task card a glass body with volume ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* move every dialog onto the glass style ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* slide a glass pill between sessions and main tabs ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* use uppercase titles and section labels across dialogs ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))


### Bug Fixes

* drop the hover lift from outline buttons ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give attachment cards the glass tile ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give code blocks an accent tinted glass tile with an inset code panel ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give every hover state the glass wash ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give recent run cards the glass tile ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* give the zoom lightbox the glass dialog surface ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* match the Artifacts tab to Files and inset the Files tree ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* move the remaining session and collection surfaces onto glass ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* round the zoom hover ring to match what it wraps ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))
* show the selected session as a glass pane ([f366481](https://github.com/emdgroup/maestro/commit/f366481e83ec3484e2ad3015da1ad788ea54d822))

## [0.42.0](https://github.com/emdgroup/maestro/compare/v0.41.0...v0.42.0) (2026-10-29)


### Features

* bring the project tabs, dialogs and popups onto Home's glass style ([eacc130](https://github.com/emdgroup/maestro/commit/eacc13057ed2f8656518210a1148bb7226fd1b38))


### Bug Fixes

* centre dialogs on whole pixels ([eacc130](https://github.com/emdgroup/maestro/commit/eacc13057ed2f8656518210a1148bb7226fd1b38))
* point the question sheet's chevron the way it moves ([eacc130](https://github.com/emdgroup/maestro/commit/eacc13057ed2f8656518210a1148bb7226fd1b38))
* show viewBox-only SVGs in the lightbox ([eacc130](https://github.com/emdgroup/maestro/commit/eacc13057ed2f8656518210a1148bb7226fd1b38))

## [0.41.0](https://github.com/emdgroup/maestro/compare/v0.40.0...v0.41.0) (2026-10-29)


### Features

* **chat:** animate the copied state on copy buttons ([1e2855e](https://github.com/emdgroup/maestro/commit/1e2855ebfdb695b301fb1dc6ef893cb58c64dad8))
* **files:** copy a file's absolute path from the Files tab header ([1e2855e](https://github.com/emdgroup/maestro/commit/1e2855ebfdb695b301fb1dc6ef893cb58c64dad8))
* link the app version to its GitHub release notes ([b8927e9](https://github.com/emdgroup/maestro/commit/b8927e969787fb91ae66526f61c2ecd7fe4d093a))
* **loops:** clarify the loop setup and hidden-files editors ([762fe66](https://github.com/emdgroup/maestro/commit/762fe666dcda2b39f60266a233c89fd0f2f0c8a4))
* **review:** move the Changes card copy button next to the file name ([1e2855e](https://github.com/emdgroup/maestro/commit/1e2855ebfdb695b301fb1dc6ef893cb58c64dad8))


### Bug Fixes

* **deps:** align katex override with direct dependency ([762fe66](https://github.com/emdgroup/maestro/commit/762fe666dcda2b39f60266a233c89fd0f2f0c8a4))

## [0.40.0](https://github.com/emdgroup/maestro/compare/v0.39.0...v0.40.0) (2026-10-29)


### Features

* **loop:** run setup steps before the checks, per-check time limits, and hide files with gitignore-style patterns ([fc9b2c4](https://github.com/emdgroup/maestro/commit/fc9b2c46bf36f4184c4d9cac837cfb628dc9966b))


### Bug Fixes

* **artifacts:** find session artifacts by scanning the artifact folders ([e49112a](https://github.com/emdgroup/maestro/commit/e49112abdec548be63c5a1d6bbb53fb1f8a452fd))
* **deps:** match the @codemirror/view override to its pinned dependency ([9ea46af](https://github.com/emdgroup/maestro/commit/9ea46af6b2bf220b6aa80fc44a622fa6c2df7290))
* **deps:** update agent-client-protocol to 3.6.0 (schema 1.13.0) ([d0b7318](https://github.com/emdgroup/maestro/commit/d0b731849ed30285c4c5af5c6cbcf0bb757d0f31))
* **loops:** let a stopped loop preparation be started again ([23fb51c](https://github.com/emdgroup/maestro/commit/23fb51cbeffc7acdcb2743487f490ce158cd1579))
* **terminal:** keep local terminal output when switching between sessions ([b542652](https://github.com/emdgroup/maestro/commit/b542652b220871c9adb12fb8df5b0c3e35d3b639))
* **utils:** show hours in elapsed times and GB in byte sizes ([dda7609](https://github.com/emdgroup/maestro/commit/dda76091f99fd21548d923fa253b3c6efc9d76bd))

## [0.39.0](https://github.com/emdgroup/maestro/compare/v0.38.0...v0.39.0) (2026-10-22)


### Features

* **sessions:** add Reload session to the session header ([86e3d98](https://github.com/emdgroup/maestro/commit/86e3d98be177b9bc4e9cd19d7b8890cf5e763303))


### Bug Fixes

* **home:** close confirmation and Add project sheets as soon as the action starts ([86e3d98](https://github.com/emdgroup/maestro/commit/86e3d98be177b9bc4e9cd19d7b8890cf5e763303))
* **loops:** hold back Approve until every manual check is ticked ([86e3d98](https://github.com/emdgroup/maestro/commit/86e3d98be177b9bc4e9cd19d7b8890cf5e763303))
* **sessions:** show agent output again after returning to a project from Home ([86e3d98](https://github.com/emdgroup/maestro/commit/86e3d98be177b9bc4e9cd19d7b8890cf5e763303))

## [0.38.0](https://github.com/emdgroup/maestro/compare/v0.37.0...v0.38.0) (2026-10-22)


### Features

* **session-history:** resume sessions through the new session dialog ([#537](https://github.com/emdgroup/maestro/issues/537)) ([9853ac8](https://github.com/emdgroup/maestro/commit/9853ac83b9cc122ed82352c3a5857ffa54bc2489))
* **usage:** drill into a day or month, filter from the model legend ([#527](https://github.com/emdgroup/maestro/issues/527)) ([ab999d4](https://github.com/emdgroup/maestro/commit/ab999d4a61e48df54ff223fe1cb37bb4d2f52042))


### Bug Fixes

* keep the seeded worktree when opening a pull request in a session ([#545](https://github.com/emdgroup/maestro/issues/545)) ([d8d2951](https://github.com/emdgroup/maestro/commit/d8d29518357a75a39f07518a7a142bf90c1fc4f1))
* show an untracked worktree as selected when starting a session in it ([#548](https://github.com/emdgroup/maestro/issues/548)) ([9f2db8d](https://github.com/emdgroup/maestro/commit/9f2db8d299c751dec055044479e909ca9a287de0))
* **ui:** replace native title tooltips with the app tooltip ([#533](https://github.com/emdgroup/maestro/issues/533)) ([068c13e](https://github.com/emdgroup/maestro/commit/068c13e8d2dfd1814ffebf9aa6527f41dd9aab2c))

## [0.37.0](https://github.com/emdgroup/maestro/compare/v0.36.0...v0.37.0) (2026-10-15)


### Features

* add a scope selector to the session Changes tab ([#509](https://github.com/emdgroup/maestro/issues/509)) ([3b1a849](https://github.com/emdgroup/maestro/commit/3b1a849a4b386ad17eb0e3262c06ed7d026a0ae0))


### Bug Fixes

* draw the plan window hatch in the foreground colour ([#504](https://github.com/emdgroup/maestro/issues/504)) ([70740c8](https://github.com/emdgroup/maestro/commit/70740c816252a53b1deaea5870d0eefe94076355))
* list user and repository scopes in Forgejo and Gitea token steps ([#514](https://github.com/emdgroup/maestro/issues/514)) ([5267063](https://github.com/emdgroup/maestro/commit/5267063fcda93a2152187b71075ad8d1fe834a5b))

## [0.36.0](https://github.com/emdgroup/maestro/compare/v0.35.1...v0.36.0) (2026-10-12)


### Features

* **home:** mark SSH hosts that do not answer ([#485](https://github.com/emdgroup/maestro/issues/485)) ([4a1e036](https://github.com/emdgroup/maestro/commit/4a1e036b7ae042b8eb0ce1c9d3b59039ceb5e5fd))
* show session tokens and cost apart from usage limits ([#503](https://github.com/emdgroup/maestro/issues/503)) ([ab6f5ad](https://github.com/emdgroup/maestro/commit/ab6f5ad80b1f2cb30a6e9962d36bf30513097bfa))


### Bug Fixes

* **markdown:** show file:// images in agent messages ([#498](https://github.com/emdgroup/maestro/issues/498)) ([fea4472](https://github.com/emdgroup/maestro/commit/fea4472ecf5ea1d1daa3326bfc2433116afee85a))

## [0.35.1](https://github.com/emdgroup/maestro/compare/v0.35.0...v0.35.1) (2026-10-06)


### Bug Fixes

* **agents:** keep the composer draft across a permission request ([#483](https://github.com/emdgroup/maestro/issues/483)) ([46a45ae](https://github.com/emdgroup/maestro/commit/46a45ae46bff4a99cb17e342e37904078ac1c25e))

## [0.35.0](https://github.com/emdgroup/maestro/compare/v0.34.0...v0.35.0) (2026-10-05)


### Features

* **home:** bound the scrolling page and add edge chevrons ([#480](https://github.com/emdgroup/maestro/issues/480)) ([2585978](https://github.com/emdgroup/maestro/commit/25859785c17e2633a273aaf90ec5061d0e722bb2))
* **worktrees:** delete worktrees in the background ([#481](https://github.com/emdgroup/maestro/issues/481)) ([c8fb6a9](https://github.com/emdgroup/maestro/commit/c8fb6a9d59c5076e17eb0c62f7cc177d141a15ff))


### Bug Fixes

* **home:** scroll the dashboard when its panels overflow ([#475](https://github.com/emdgroup/maestro/issues/475)) ([9253bb8](https://github.com/emdgroup/maestro/commit/9253bb85bf0b4d79308103f8609d06ecee456e4d))

## [0.34.0](https://github.com/emdgroup/maestro/compare/v0.33.0...v0.34.0) (2026-10-05)


### Features

* **server:** hold project locks in the daemon and allow takeovers ([#462](https://github.com/emdgroup/maestro/issues/462)) ([be4ecf2](https://github.com/emdgroup/maestro/commit/be4ecf2420347b57d6a3b07efda9a2f4ad778699))


### Bug Fixes

* **automations:** make the whole row open an automation's run history ([#466](https://github.com/emdgroup/maestro/issues/466)) ([88835cc](https://github.com/emdgroup/maestro/commit/88835cc71853420c0521e290d2e4ab2f87159809))

## [0.33.0](https://github.com/emdgroup/maestro/compare/v0.32.0...v0.33.0) (2026-09-28)


### Features

* **kanban:** move issue import into the create task header ([#458](https://github.com/emdgroup/maestro/issues/458)) ([6136023](https://github.com/emdgroup/maestro/commit/6136023575707c66435735e6c389bfc35e89b43a))


### Bug Fixes

* **activity:** make file paths in agent replies open the file ([#459](https://github.com/emdgroup/maestro/issues/459)) ([e31ae58](https://github.com/emdgroup/maestro/commit/e31ae583a762d7b9f3cfd38e4cd15768d66131fb))
* **collections:** move card tag chips to the footer ([#460](https://github.com/emdgroup/maestro/issues/460)) ([9e2f8ba](https://github.com/emdgroup/maestro/commit/9e2f8bafb7b9723418a00b585f7a077ae4136041))
* **kanban:** show an imported issue's title in the task title field ([#454](https://github.com/emdgroup/maestro/issues/454)) ([fdcc57c](https://github.com/emdgroup/maestro/commit/fdcc57c65ba6d3d023459e8a86d79aabf2575cc5))

## [0.32.0](https://github.com/emdgroup/maestro/compare/v0.31.0...v0.32.0) (2026-09-27)


### Features

* **collections:** rework the skill and MCP editors ([#446](https://github.com/emdgroup/maestro/issues/446)) ([ef55d54](https://github.com/emdgroup/maestro/commit/ef55d54fb91a5b2b8b9acf071adf4fe50da4d21d))


### Bug Fixes

* **collections:** install catalog skills whole and stop spending the download limit on cards ([#450](https://github.com/emdgroup/maestro/issues/450)) ([a887eea](https://github.com/emdgroup/maestro/commit/a887eea0dc450b92f23ce713da01b09160132264))
* **csp:** allow audio and video sources in the app CSP ([#451](https://github.com/emdgroup/maestro/issues/451)) ([1a76857](https://github.com/emdgroup/maestro/commit/1a76857669caa66826d5206da38f59c82924d77a))
* **integration:** list Linear issues and show the team by name ([#448](https://github.com/emdgroup/maestro/issues/448)) ([9520bbb](https://github.com/emdgroup/maestro/commit/9520bbb0b718dd6c162d7c5e38a714b3596ff839))
* **server:** let every Maestro window attach to the daemon at once ([#449](https://github.com/emdgroup/maestro/issues/449)) ([33099df](https://github.com/emdgroup/maestro/commit/33099dfb49c10d9001056fc69fb0c07713c1fe35))

## [0.31.0](https://github.com/emdgroup/maestro/compare/v0.30.1...v0.31.0) (2026-09-25)


### Features

* **collections:** add Skills and MCP servers sections ([#444](https://github.com/emdgroup/maestro/issues/444)) ([61f13c4](https://github.com/emdgroup/maestro/commit/61f13c4654518b3b0476f6b04ce69fb078ed58e4))

## [0.30.1](https://github.com/emdgroup/maestro/compare/v0.30.0...v0.30.1) (2026-09-24)


### Bug Fixes

* **canvas:** stop the canvas import from catching composer pastes ([#442](https://github.com/emdgroup/maestro/issues/442)) ([4f88f62](https://github.com/emdgroup/maestro/commit/4f88f62ad647d56d8a987abb3d27f412639e6882))
* **server:** ask before replacing a busy maestro-server from another build ([#439](https://github.com/emdgroup/maestro/issues/439)) ([cf260bf](https://github.com/emdgroup/maestro/commit/cf260bf5ea46dc9ba8ab444cd6a2325eb928eec7))

## [0.30.0](https://github.com/emdgroup/maestro/compare/v0.29.0...v0.30.0) (2026-09-23)


### Features

* **worktrees:** start a session from a worktree card ([#426](https://github.com/emdgroup/maestro/issues/426)) ([160bacc](https://github.com/emdgroup/maestro/commit/160bacca7db0cfc516f645e270ed942851f792a1))


### Bug Fixes

* **integration:** send Linear API keys without the Bearer prefix ([#428](https://github.com/emdgroup/maestro/issues/428)) ([7cc3cea](https://github.com/emdgroup/maestro/commit/7cc3ceae2295cf78ce06002174120b53c1273049))

## [0.29.0](https://github.com/emdgroup/maestro/compare/v0.28.0...v0.29.0) (2026-09-23)


### Features

* **acp:** drop per-option borders in the elicitation card ([#425](https://github.com/emdgroup/maestro/issues/425)) ([cdce07a](https://github.com/emdgroup/maestro/commit/cdce07ae13c322762a03aa82bdd259486622f3ef))
* **kanban:** show the branch a task works on instead of a constant label ([#419](https://github.com/emdgroup/maestro/issues/419)) ([d9be2af](https://github.com/emdgroup/maestro/commit/d9be2af1105fae898c596e24f00e23d293bb87eb))


### Bug Fixes

* **acp:** make "Other" an option in the elicitation card ([#423](https://github.com/emdgroup/maestro/issues/423)) ([088c25f](https://github.com/emdgroup/maestro/commit/088c25fb4282815c464a6058b306b2daeee01ced))


### Performance Improvements

* **diff:** keep a large diff out of a panel resize ([#421](https://github.com/emdgroup/maestro/issues/421)) ([0ccab96](https://github.com/emdgroup/maestro/commit/0ccab96585cd48576f8151d1923434ab9b008444))

## [0.28.0](https://github.com/emdgroup/maestro/compare/v0.27.2...v0.28.0) (2026-09-19)


### Features

* **canvas:** import a surface, and keep canvases with their session ([#416](https://github.com/emdgroup/maestro/issues/416)) ([e54419c](https://github.com/emdgroup/maestro/commit/e54419caa8a92f9814240c627068e7a0f5b866a4))


### Bug Fixes

* **canvas:** give a viewport-sized surface the panel's height ([#418](https://github.com/emdgroup/maestro/issues/418)) ([97a6673](https://github.com/emdgroup/maestro/commit/97a66736673276c7517843f4fd1b99101bd1cb66))
* **diff:** pair a deleted file with the untracked one it moved to ([#413](https://github.com/emdgroup/maestro/issues/413)) ([c7edd1a](https://github.com/emdgroup/maestro/commit/c7edd1a573eb92370f4d618d8cf461830f0532f9))

## [0.27.2](https://github.com/emdgroup/maestro/compare/v0.27.1...v0.27.2) (2026-09-17)


### Bug Fixes

* **deps:** align react-dom with react 19.3.0 ([#405](https://github.com/emdgroup/maestro/issues/405)) ([b9ea6a0](https://github.com/emdgroup/maestro/commit/b9ea6a0bb4fa741f7bc0e582076ae50d57ce4ddd))

## [0.27.1](https://github.com/emdgroup/maestro/compare/v0.27.0...v0.27.1) (2026-09-15)


### Bug Fixes

* **review:** stop the review tab crashing on open ([#384](https://github.com/emdgroup/maestro/issues/384)) ([bdac2de](https://github.com/emdgroup/maestro/commit/bdac2deb5b5ed40aad0b44459236bc11d9ad3bed))
* **sessions:** stop a session from being restored twice on project open ([#385](https://github.com/emdgroup/maestro/issues/385)) ([0a70e16](https://github.com/emdgroup/maestro/commit/0a70e16eb4fe2eadf5a1a92ee5e97919d567db2b))

## [0.27.0](https://github.com/emdgroup/maestro/compare/v0.26.0...v0.27.0) (2026-09-15)


### Features

* **files:** render an HTML file as a page, not as source ([#379](https://github.com/emdgroup/maestro/issues/379)) ([ce28ae1](https://github.com/emdgroup/maestro/commit/ce28ae18b253ce6f3f54cc673a30ffdf1a4aa382))
* **side-panel:** name the open file on a Files tab hover ([#382](https://github.com/emdgroup/maestro/issues/382)) ([80a9c3b](https://github.com/emdgroup/maestro/commit/80a9c3b6f10b17635b64a8a584e3aed076a0b7bb))


### Bug Fixes

* **files:** move the folder highlight to the open file's parent ([#381](https://github.com/emdgroup/maestro/issues/381)) ([cb8ae79](https://github.com/emdgroup/maestro/commit/cb8ae79e407c1b90ea54f7af9293cb0bf2ea5a58))
* **tasks:** show a running task's workspace as a branch chip ([#383](https://github.com/emdgroup/maestro/issues/383)) ([8f5a8f3](https://github.com/emdgroup/maestro/commit/8f5a8f34629cc8fdd88fd727700ba76439832b41))

## [0.26.0](https://github.com/emdgroup/maestro/compare/v0.25.1...v0.26.0) (2026-09-14)


### Features

* **diff:** show sizes and image previews for binary files ([#364](https://github.com/emdgroup/maestro/issues/364)) ([ee03c7a](https://github.com/emdgroup/maestro/commit/ee03c7a2ca5d909ef4a04f6e232e385add706cf6))
* **sessions:** show which task role a session is running ([#368](https://github.com/emdgroup/maestro/issues/368)) ([b3fe263](https://github.com/emdgroup/maestro/commit/b3fe263badcb6db0cacc31673eeb49b04cca39db))
* **tasks:** let the user end an agent review and take it over ([#366](https://github.com/emdgroup/maestro/issues/366)) ([83182e1](https://github.com/emdgroup/maestro/commit/83182e1fb75795e096b17c5fcd944d6b7f34ec6e))
* **tasks:** split the task detail modal into Details and Outcome tabs ([#370](https://github.com/emdgroup/maestro/issues/370)) ([780766d](https://github.com/emdgroup/maestro/commit/780766d8f66c44f24d40a6e95be1ea75f89db86e))


### Bug Fixes

* **activity:** render images an agent writes in the stream ([#372](https://github.com/emdgroup/maestro/issues/372)) ([2a28575](https://github.com/emdgroup/maestro/commit/2a28575ccaa95dd2435126d3d67c820d308d9126))
* **agents:** hold the session close button until the rail finishes expanding ([#375](https://github.com/emdgroup/maestro/issues/375)) ([9764090](https://github.com/emdgroup/maestro/commit/97640907551374d2b27afcf65500fa95fdacd891))
* **dev:** keep HMR working when the dev server runs from a worktree ([#361](https://github.com/emdgroup/maestro/issues/361)) ([d8a1579](https://github.com/emdgroup/maestro/commit/d8a1579aad43f2016b738abe916b60c1919932fe))
* **files:** open a file:// link from an agent message on Windows ([#371](https://github.com/emdgroup/maestro/issues/371)) ([6c8993a](https://github.com/emdgroup/maestro/commit/6c8993ab52b664f4f0afc3aad5c437443d7ec738))
* **kanban:** keep the card footer to two controls ([#367](https://github.com/emdgroup/maestro/issues/367)) ([6c96ac9](https://github.com/emdgroup/maestro/commit/6c96ac941bfd57aedd7a2dbad069d7a3532425ed))
* **kanban:** lift the task card off the column and stop the activity text pulsing ([#373](https://github.com/emdgroup/maestro/issues/373)) ([88cf39b](https://github.com/emdgroup/maestro/commit/88cf39bc8277794f9037312853bf6dc464a5d935))
* **kanban:** widen the task detail modal now that its body sits in tabs ([#377](https://github.com/emdgroup/maestro/issues/377)) ([0c79222](https://github.com/emdgroup/maestro/commit/0c79222ee22e8c8f18b67bd6f110c53bcf522fd7))
* **review:** clear a file's viewed mark when its diff changes ([#374](https://github.com/emdgroup/maestro/issues/374)) ([5f8d976](https://github.com/emdgroup/maestro/commit/5f8d976ea5492ce8dd5ad090c32968eed3fcc1eb))
* **session-history:** list sessions from deleted worktrees and unspawned agents ([#376](https://github.com/emdgroup/maestro/issues/376)) ([97c4a4d](https://github.com/emdgroup/maestro/commit/97c4a4da2a5a67c10f425631d5dc491fade3ea98))

## [0.25.1](https://github.com/emdgroup/maestro/compare/v0.25.0...v0.25.1) (2026-09-11)


### Bug Fixes

* **files:** open the file list in an empty Files tab ([#359](https://github.com/emdgroup/maestro/issues/359)) ([d57b752](https://github.com/emdgroup/maestro/commit/d57b752dfdce8e5d36cbfc450bd631899ee75102))
* **sync-path:** sync the application path with the shell ([#358](https://github.com/emdgroup/maestro/issues/358)) ([a85f7e3](https://github.com/emdgroup/maestro/commit/a85f7e30b87f71d996d6aa9f831397aa0ee366ee))

## [0.25.0](https://github.com/emdgroup/maestro/compare/v0.24.0...v0.25.0) (2026-09-10)


### Features

* **tasks:** let a task skip the planning or review stage ([#357](https://github.com/emdgroup/maestro/issues/357)) ([25b119a](https://github.com/emdgroup/maestro/commit/25b119aba769ed842453104a2302afe73ea24980))


### Bug Fixes

* **settings:** never offer a pipeline profile a value its agent lacks ([#355](https://github.com/emdgroup/maestro/issues/355)) ([38b27ea](https://github.com/emdgroup/maestro/commit/38b27ea6469434e207b89a48c179450d10bd2eca))

## [0.24.0](https://github.com/emdgroup/maestro/compare/v0.23.0...v0.24.0) (2026-09-09)

### Features

- replace native title tooltips with the tooltip component ([#350](https://github.com/emdgroup/maestro/issues/350)) ([f3ff55b](https://github.com/emdgroup/maestro/commit/f3ff55bc84f3f4c75549a2fe4cf932b0baf7da13))
- **settings:** restore the startup tab control and rework two appearance controls ([#348](https://github.com/emdgroup/maestro/issues/348)) ([d2b4eba](https://github.com/emdgroup/maestro/commit/d2b4eba9ae50f03e87ae33ab0f8cc96022a0dd88))

## [0.23.0](https://github.com/emdgroup/maestro/compare/v0.22.0...v0.23.0) (2026-09-09)

### Features

- pin the repository card and fetch before reading its counts ([#341](https://github.com/emdgroup/maestro/issues/341)) ([e8bbc1f](https://github.com/emdgroup/maestro/commit/e8bbc1f0666f307838d6b5eb9b703647baa0aa80))

### Bug Fixes

- make the unmerged-archive dialog's actions readable and fit ([#339](https://github.com/emdgroup/maestro/issues/339)) ([8b45449](https://github.com/emdgroup/maestro/commit/8b4544942d5618345ae9399a5a90e534a39398e5))

## [0.22.0](https://github.com/emdgroup/maestro/compare/v0.21.0...v0.22.0) (2026-09-08)

### Features

- answer a plan review from the stream ([#335](https://github.com/emdgroup/maestro/issues/335)) ([7513b71](https://github.com/emdgroup/maestro/commit/7513b71a8623225cf53a7109c074d505dbfe069d))
- reduce the CPU cost of the accent bubble animation ([#330](https://github.com/emdgroup/maestro/issues/330)) ([87e2848](https://github.com/emdgroup/maestro/commit/87e284882191124dd7376abc0b1d460bb854ffeb))

### Bug Fixes

- send session notifications on Windows ([#320](https://github.com/emdgroup/maestro/issues/320)) ([7672b8b](https://github.com/emdgroup/maestro/commit/7672b8b33426b57ad9fc59da5748e4d652770129))

## [0.21.0](https://github.com/emdgroup/maestro/compare/v0.20.0...v0.21.0) (2026-09-02)

### Features

- **worktrees:** push and pull from the worktree cards ([#307](https://github.com/emdgroup/maestro/issues/307)) ([4fc73aa](https://github.com/emdgroup/maestro/commit/4fc73aa432468ff5a7b081d386acc8bbf95577d5))
- **worktrees:** show a project's open pull requests ([#311](https://github.com/emdgroup/maestro/issues/311)) ([434a336](https://github.com/emdgroup/maestro/commit/434a3361a3eda5e4cd1ec4001cfb51c9d40dfeb6))

## [0.20.0](https://github.com/emdgroup/maestro/compare/v0.19.0...v0.20.0) (2026-08-31)

### Features

- **settings:** reorganise the project pages and surface code hosting ([#304](https://github.com/emdgroup/maestro/issues/304)) ([6801b66](https://github.com/emdgroup/maestro/commit/6801b664e7ca7cd0c7d633cc5e6c97e076f0f2c3))

### Bug Fixes

- treat scrolling to the bottom as pressing the scroll-to-bottom button ([#300](https://github.com/emdgroup/maestro/issues/300)) ([e8a8ea2](https://github.com/emdgroup/maestro/commit/e8a8ea297abc3edd56a5ca67df33e6b00bc62fc3))

## [0.19.0](https://github.com/emdgroup/maestro/compare/v0.18.0...v0.19.0) (2026-08-31)

### Features

- comment on a range of lines in review diffs ([#273](https://github.com/emdgroup/maestro/issues/273)) ([e0c792e](https://github.com/emdgroup/maestro/commit/e0c792e15fffce05ba028b18ed7dfd8db70ecf31))
- prune stale Maestro branches from the Worktrees view ([#272](https://github.com/emdgroup/maestro/issues/272)) ([3a522ab](https://github.com/emdgroup/maestro/commit/3a522ab4662db43b93a983a8e07a540df2ff45c3))

## [0.18.0](https://github.com/emdgroup/maestro/compare/v0.17.0...v0.18.0) (2026-08-27)

### Features

- give each project its own accent colour ([#248](https://github.com/emdgroup/maestro/issues/248)) ([edeb97a](https://github.com/emdgroup/maestro/commit/edeb97ac0dd5ad9fb51ef0193a0a570da9d6d712))

### Bug Fixes

- let the header bubbles show through the project chip in light theme ([#252](https://github.com/emdgroup/maestro/issues/252)) ([01232d9](https://github.com/emdgroup/maestro/commit/01232d900359c94ae1e4e675d9e6500935865c01))
- limit review file open-in-tab click to the file name ([#243](https://github.com/emdgroup/maestro/issues/243)) ([c2271d5](https://github.com/emdgroup/maestro/commit/c2271d52ab4be6dabdffdf4f7597a53f86581af2))
- render YAML frontmatter as a table ([#247](https://github.com/emdgroup/maestro/issues/247)) ([98f7cac](https://github.com/emdgroup/maestro/commit/98f7cacf4511da97c27bfd063db754d6bb774c88))
- stop the plan rail comet stair-stepping its top edge ([#245](https://github.com/emdgroup/maestro/issues/245)) ([0e0d491](https://github.com/emdgroup/maestro/commit/0e0d491def4347e08da99d8ba614ff9f7a3fe4c6))
- tell the user when an attachment is too large to send ([#251](https://github.com/emdgroup/maestro/issues/251)) ([833f053](https://github.com/emdgroup/maestro/commit/833f0535d0c4326a7c70826b56b3d7522bdcea93))

## [0.17.0](https://github.com/emdgroup/maestro/compare/v0.16.0...v0.17.0) (2026-08-08)

### Features

- annotate a canvas by picking a component or marqueeing a region ([#216](https://github.com/emdgroup/maestro/issues/216)) ([76994a6](https://github.com/emdgroup/maestro/commit/76994a6c8ffb26a50e0e394f151622fb11f63724))
- annotate a session's plan and diff, then send the notes back ([#202](https://github.com/emdgroup/maestro/issues/202)) ([7d2c93f](https://github.com/emdgroup/maestro/commit/7d2c93f9cc2604217094a4cf54c2351e5596e2ec))
- open and copy a review file's path from its card header ([#213](https://github.com/emdgroup/maestro/issues/213)) ([98c8c73](https://github.com/emdgroup/maestro/commit/98c8c735e41e2e5b3477321fa6dc3089b4dcda25))
- replace the webview context menu with an app-controlled one ([#212](https://github.com/emdgroup/maestro/issues/212)) ([1a69e13](https://github.com/emdgroup/maestro/commit/1a69e137e005c487cfd586c9fb61d4a69c0d8a9b))
- scroll the active side panel tab clear of the strip edges ([#210](https://github.com/emdgroup/maestro/issues/210)) ([68099e7](https://github.com/emdgroup/maestro/commit/68099e7ba59fac284bbe65bbabdf514f08c4760d))
- toggle hidden files in the workspace file tree ([#205](https://github.com/emdgroup/maestro/issues/205)) ([18d99dd](https://github.com/emdgroup/maestro/commit/18d99dd2d7fd5118a714ffd57d74c5e827fc4bc6))

### Bug Fixes

- keep the connection server alive when the last session closes ([#199](https://github.com/emdgroup/maestro/issues/199)) ([25fa04c](https://github.com/emdgroup/maestro/commit/25fa04c05000b2934c84929875e34fcfbbcf7e5c))
- keep the pinned user message working across session switches ([#227](https://github.com/emdgroup/maestro/issues/227)) ([eae2400](https://github.com/emdgroup/maestro/commit/eae24002de42f48952cd6d3ce095a0e70ae03976))
- paint inline diff rows across the full scroll width ([#215](https://github.com/emdgroup/maestro/issues/215)) ([46b944c](https://github.com/emdgroup/maestro/commit/46b944c89f6fd2282a1873631950e1b688457b7a))
- resolve @-mention file URIs against the session's worktree ([#204](https://github.com/emdgroup/maestro/issues/204)) ([66aed7f](https://github.com/emdgroup/maestro/commit/66aed7f2d8ac12efe6ea5150e52b54bfa2d870b3))
- root the workspace file browser at the session's worktree ([#218](https://github.com/emdgroup/maestro/issues/218)) ([44772f4](https://github.com/emdgroup/maestro/commit/44772f443499d259d8a0b6d18dac050cf2c59207))
- stop failed worktree removal leaving orphaned directories on Windows ([#217](https://github.com/emdgroup/maestro/issues/217)) ([05f6a3e](https://github.com/emdgroup/maestro/commit/05f6a3ea2abbe242fc95783281b40c0b0bd287ad))
- stop sessions getting stuck in "thinking" with a dead interrupt button ([#207](https://github.com/emdgroup/maestro/issues/207)) ([45aaa79](https://github.com/emdgroup/maestro/commit/45aaa793a77b18dacf0bd0240ad1284791866da3))
- stop wide content pushing the user bubble off the stream ([#209](https://github.com/emdgroup/maestro/issues/209)) ([a920546](https://github.com/emdgroup/maestro/commit/a9205465cec22cc9ca63cb0bd5ac8dca279ddbbb))
- use the accent color for selected text ([#200](https://github.com/emdgroup/maestro/issues/200)) ([da13f22](https://github.com/emdgroup/maestro/commit/da13f22e38c4b4dc56a52e5a1e4e7998dbb3bac9))

## [0.16.0](https://github.com/emdgroup/maestro/compare/v0.15.0...v0.16.0) (2026-07-31)

### Features

- download files to a folder over any connection ([#190](https://github.com/emdgroup/maestro/issues/190)) ([d454a59](https://github.com/emdgroup/maestro/commit/d454a597be431dc967a83c11555436ede94f914b))
- open the interactive terminal inside container projects ([#189](https://github.com/emdgroup/maestro/issues/189)) ([746be39](https://github.com/emdgroup/maestro/commit/746be3937367319b7e94e9e20ab20eeae2d1458f))
- report connection health for every connection type ([#191](https://github.com/emdgroup/maestro/issues/191)) ([99b8693](https://github.com/emdgroup/maestro/commit/99b8693182b952ad80fa71f8220461502e100303))

### Bug Fixes

- ask better questions in the maestro-custom-agents skill ([e860590](https://github.com/emdgroup/maestro/commit/e86059017f5f1e57daaee2db84525c3e1a8a371d))
- capture session start SHA for container projects ([#184](https://github.com/emdgroup/maestro/issues/184)) ([68194e2](https://github.com/emdgroup/maestro/commit/68194e2a3c4a01c7e1d508dec583b813f4e9007d))
- clip ScrollArea to its max-height ([#195](https://github.com/emdgroup/maestro/issues/195)) ([0e45b22](https://github.com/emdgroup/maestro/commit/0e45b2247bdb0263265bcd9372b32bdaefc714e5))
- detect the container CLI with the which crate ([#188](https://github.com/emdgroup/maestro/issues/188)) ([3c51d78](https://github.com/emdgroup/maestro/commit/3c51d781a72533ec948e601f70b7cdb4de5d3537))
- keep the canvas title visible when several canvases exist ([#192](https://github.com/emdgroup/maestro/issues/192)) ([1424854](https://github.com/emdgroup/maestro/commit/142485401f76910bf461f24dc1745889a7884efb))
- open files from artifact cards on remote connections ([#187](https://github.com/emdgroup/maestro/issues/187)) ([598e774](https://github.com/emdgroup/maestro/commit/598e774746ddd83e6fc2bcef5a7f6e61f0bb1b66))
- probe the WSL distro architecture before deploying maestro-server ([#186](https://github.com/emdgroup/maestro/issues/186)) ([2fc4560](https://github.com/emdgroup/maestro/commit/2fc4560eb10533207c3cad6da30dd890bb976794))
- scroll the side panel tab bar horizontally when tabs overflow ([#196](https://github.com/emdgroup/maestro/issues/196)) ([b3325db](https://github.com/emdgroup/maestro/commit/b3325db6297e1cb0b4f840bad52ea000eaeb1676))
- show "needs your input" during elicitation requests ([#193](https://github.com/emdgroup/maestro/issues/193)) ([9bdd095](https://github.com/emdgroup/maestro/commit/9bdd095b2037d24505199c674f08cc87b1e06b40))

## [0.15.0](https://github.com/emdgroup/maestro/compare/v0.14.0...v0.15.0) (2026-07-31)

### Features

- let a project default new sessions to an existing worktree ([#176](https://github.com/emdgroup/maestro/issues/176)) ([4970b85](https://github.com/emdgroup/maestro/commit/4970b85ba5a75141ad58249acfebe0baf51ec959))

### Bug Fixes

- acp session spawn race, SSH PTY no-wait, prompt capabilities on reconnect ([#181](https://github.com/emdgroup/maestro/issues/181)) ([d96d2be](https://github.com/emdgroup/maestro/commit/d96d2be92cbc99842e360ffa19eb6aef8152be91))
- allow terminal sessions on the main worktree ([#178](https://github.com/emdgroup/maestro/issues/178)) ([a773422](https://github.com/emdgroup/maestro/commit/a7734222aaaff0dc93307250eb068839468d6a94))
- permission card overflow on long commands ([#179](https://github.com/emdgroup/maestro/issues/179)) ([eb1c494](https://github.com/emdgroup/maestro/commit/eb1c49445993d9f040b6bd7177d964e1cd0bad79))
- user message bubble overflow at minimum stream width ([#180](https://github.com/emdgroup/maestro/issues/180)) ([0282525](https://github.com/emdgroup/maestro/commit/0282525b6c9127eb6d1a49609d96bc59f08efba1))

## [0.14.0](https://github.com/emdgroup/maestro/compare/v0.13.0...v0.14.0) (2026-07-29)

### Features

- always reopen sessions on startup ([#150](https://github.com/emdgroup/maestro/issues/150)) ([9bf8e17](https://github.com/emdgroup/maestro/commit/9bf8e17f7e17da1b03344f3c6706b55d9edfde3a))
- label a search by what it looked for ([8f42865](https://github.com/emdgroup/maestro/commit/8f428650e4695c23aba5f2ab80fa1f52819bdc89))
- name an MCP tool call by what it does ([#147](https://github.com/emdgroup/maestro/issues/147)) ([11bd6d7](https://github.com/emdgroup/maestro/commit/11bd6d7a97033de18abf4a70d38ae69eb2ccd162))
- notify when an agent finishes, blocks, or fails ([#164](https://github.com/emdgroup/maestro/issues/164)) ([124e0aa](https://github.com/emdgroup/maestro/commit/124e0aa2df82ad743cf7cc1703061157286170f6))

### Bug Fixes

- always lead a search row with "Search" ([9cd6532](https://github.com/emdgroup/maestro/commit/9cd6532fcd2299e3a267b13d0d52e1b574d0137f))
- give the resize separator the panels' background ([00c1a58](https://github.com/emdgroup/maestro/commit/00c1a5842530389d47e5d60ab87a1f56e4f69025))
- give the session side panel three real states ([#153](https://github.com/emdgroup/maestro/issues/153)) ([170cc22](https://github.com/emdgroup/maestro/commit/170cc227a2889d3c0aba0cb575323be6861f60b8))
- hide the side panel separator and steady the stream ([#159](https://github.com/emdgroup/maestro/issues/159)) ([a5d6e94](https://github.com/emdgroup/maestro/commit/a5d6e94958d8de88b9abe20ccfb241cc4d2babcb))
- keep one agent reply in one bubble ([#148](https://github.com/emdgroup/maestro/issues/148)) ([d0958ff](https://github.com/emdgroup/maestro/commit/d0958ff68479151fd15ffb891d3633bca48a075d))
- keep the failure count to the summary line ([ff701ff](https://github.com/emdgroup/maestro/commit/ff701ff3b0cd88212d52edd7d72e75173b89f772))
- keep the message timestamp ticking ([#158](https://github.com/emdgroup/maestro/issues/158)) ([44a85cd](https://github.com/emdgroup/maestro/commit/44a85cd5b78ab1b3ec30b1f06822b160780f1447))
- keep the session branch live and stop badging busy worktrees unused ([#160](https://github.com/emdgroup/maestro/issues/160)) ([44aa770](https://github.com/emdgroup/maestro/commit/44aa770f5ca380271a59f7c0789d43c14a959af8))
- let a tool call update refine its kind ([#151](https://github.com/emdgroup/maestro/issues/151)) ([8b13255](https://github.com/emdgroup/maestro/commit/8b1325572bd845c6d9e17a7dc181ba65dd71b60a))
- make the session Review tab show what git says changed ([#146](https://github.com/emdgroup/maestro/issues/146)) ([c998dbd](https://github.com/emdgroup/maestro/commit/c998dbd4a180dabc91b28913b9bb99843762ce75))
- make the session side panel resizable again ([#157](https://github.com/emdgroup/maestro/issues/157)) ([a90bdd1](https://github.com/emdgroup/maestro/commit/a90bdd1d485e4899b2ab6524e9eee8dbbfeb8f80))
- make the worktree selector match the branch picker ([#163](https://github.com/emdgroup/maestro/issues/163)) ([90d7969](https://github.com/emdgroup/maestro/commit/90d7969ab223b74188c18e16611cc29c00c4046e))
- mark a shell row that runs git as repository work ([46faefd](https://github.com/emdgroup/maestro/commit/46faefd20964490fc6fa8acd36f2a65ee78e7355))
- measure the side panel's width when it wants to expand ([#162](https://github.com/emdgroup/maestro/issues/162)) ([8d43d4b](https://github.com/emdgroup/maestro/commit/8d43d4bed42e04b2e50fff4f50f10bfac650d412))
- open a file that lives outside the project ([#155](https://github.com/emdgroup/maestro/issues/155)) ([c268627](https://github.com/emdgroup/maestro/commit/c268627a1deaeb3f475c9026405f657e7fdb63b9))
- replace the new-worktree checkbox with a New/Existing toggle ([#161](https://github.com/emdgroup/maestro/issues/161)) ([3d50437](https://github.com/emdgroup/maestro/commit/3d504375ac188412fff435b36c1ae716c4937c48))
- stop deleting worktrees sessions are still using ([#149](https://github.com/emdgroup/maestro/issues/149)) ([75d6da2](https://github.com/emdgroup/maestro/commit/75d6da2130fc555706585f68e907e1d1e447c2c9))
- stop the action bar from setting the message bubble's width ([c75f183](https://github.com/emdgroup/maestro/commit/c75f1838fd4623177d51bc8e8524fee0543a3354))

## [0.13.0](https://github.com/emdgroup/maestro/compare/v0.12.1...v0.13.0) (2026-07-29)

### Features

- auto-advance elicitation to next question on single-select ([#138](https://github.com/emdgroup/maestro/issues/138)) ([074badb](https://github.com/emdgroup/maestro/commit/074badbafacb28602644c50943a49bf08d43e35c))
- create a worktree from the new session dialog ([#137](https://github.com/emdgroup/maestro/issues/137)) ([581f55c](https://github.com/emdgroup/maestro/commit/581f55c49e91e3ac3c049d7f4082e382d174e768))
- detect issue tracking provider from the git remote ([#132](https://github.com/emdgroup/maestro/issues/132)) ([70947ff](https://github.com/emdgroup/maestro/commit/70947ffe9a984a4982e19defc86dce1cc6c5708f))
- restyle the elicitation summary card and inset the prompt ([#139](https://github.com/emdgroup/maestro/issues/139)) ([378ad34](https://github.com/emdgroup/maestro/commit/378ad34df88e94ef7fcecc0887dbd11d5a516629))
- show an expanded command as a coloured code block ([#135](https://github.com/emdgroup/maestro/issues/135)) ([f40eade](https://github.com/emdgroup/maestro/commit/f40eadef17e410cd3e9443a8e1f4001e1464fe36))
- surface the tool call detail the ACP payload already carries ([#140](https://github.com/emdgroup/maestro/issues/140)) ([2e599f9](https://github.com/emdgroup/maestro/commit/2e599f939105344c5573b02ec7f6019bb19229a0))
- unbox tool output and make a file row's name a link to the file ([#142](https://github.com/emdgroup/maestro/issues/142)) ([7fd5d17](https://github.com/emdgroup/maestro/commit/7fd5d1759e7f0caadc03d43b36debda842e6ec3b))

### Bug Fixes

- give every tool call row one layout ([#144](https://github.com/emdgroup/maestro/issues/144)) ([3374631](https://github.com/emdgroup/maestro/commit/3374631ffe42f1911df10ccdabe696c4c38c933e))
- hide console window flashes on Windows ([4ca1a2a](https://github.com/emdgroup/maestro/commit/4ca1a2acc16e222b325939e7f858cd1cfec53fdf))
- keep the chevron beside the label and the toggle off the row ([6651844](https://github.com/emdgroup/maestro/commit/66518447e47b1a16ed6438290eda991ed08c1f3c))
- preserve line breaks in expanded tool call output ([#136](https://github.com/emdgroup/maestro/issues/136)) ([a628581](https://github.com/emdgroup/maestro/commit/a6285817af0aee4a24ba9a26c2873c2ce3b74bf5))
- stop out-of-turn session updates from arming the turn flag ([2879561](https://github.com/emdgroup/maestro/commit/2879561fb38e1ed2cca72ee200f7cf516b4c13a2))
- strip Windows extended-length prefix from canonicalized repo paths ([#134](https://github.com/emdgroup/maestro/issues/134)) ([7fcd7be](https://github.com/emdgroup/maestro/commit/7fcd7bea13d587cfe0c5a4db06b1bdfaebeba5f9))

## [0.12.1](https://github.com/emdgroup/maestro/compare/v0.12.0...v0.12.1) (2026-07-28)

### Bug Fixes

- improve tool call group labels and render content as markdown ([21a1089](https://github.com/emdgroup/maestro/commit/21a10893895f44108f002a7d5abddb77c8b07d34))
- keep compose bar locked while waiting for first agent response ([8ca266c](https://github.com/emdgroup/maestro/commit/8ca266cce6cbb83f29a055a88a6856e8245a4478))
- make tool call groups always expandable and skip redundant title in inline mode ([b5cb065](https://github.com/emdgroup/maestro/commit/b5cb06562ac2863a1a3756f54f8205ea199e1f77))
- make tool calls easier to open while the stream moves ([#128](https://github.com/emdgroup/maestro/issues/128)) ([07673f2](https://github.com/emdgroup/maestro/commit/07673f2352f945ab3ee804f50cb22a9bf681101b))
- record the released versions in Cargo.lock ([#126](https://github.com/emdgroup/maestro/issues/126)) ([64fcdbf](https://github.com/emdgroup/maestro/commit/64fcdbf8aa450b32fe141553c25cf430ccdf5e60))
- session sidebar alignment and close button ([0ee3d73](https://github.com/emdgroup/maestro/commit/0ee3d7368675f730efe501b25aff8352f19b56d3))
- terminal display corruption when switching tabs ([#129](https://github.com/emdgroup/maestro/issues/129)) ([55ebbbd](https://github.com/emdgroup/maestro/commit/55ebbbd2630e8a0786a775c0cd8d478b4d842cc9))
- use natural-English labels and category-based alias grouping for tool call groups ([b3aa12a](https://github.com/emdgroup/maestro/commit/b3aa12af7c22b471c253acbd8ec8b35ae3d4f982))

## [0.12.0](https://github.com/emdgroup/maestro/compare/v0.11.0...v0.12.0) (2026-07-27)

### Features

- add glab CLI credential detection and refactor agent session sidebar ([a96eb6f](https://github.com/emdgroup/maestro/commit/a96eb6f3e0aa3118f830526f698b6097b1faf908))
- forward project additional workspace roots to ACP agents ([#118](https://github.com/emdgroup/maestro/issues/118)) ([c260c9b](https://github.com/emdgroup/maestro/commit/c260c9bc7ba65321fa73b8486e8e80060de05acb))
- forward project MCP servers to ACP agents ([#117](https://github.com/emdgroup/maestro/issues/117)) ([ee2c725](https://github.com/emdgroup/maestro/commit/ee2c725e5a9cd294c5beae1552c66d31b77bf5fe))
- let users choose the log level and location ([#114](https://github.com/emdgroup/maestro/issues/114)) ([7734d16](https://github.com/emdgroup/maestro/commit/7734d166f6b6740b015e489f457afa8416e3fde1))
- persist canvas surfaces to .maestro/canvases/ and restore on session load ([2db716a](https://github.com/emdgroup/maestro/commit/2db716a049491e088f797a09dd88ed68e2995df1))

### Bug Fixes

- correct three ACP v1 client conformance bugs ([#116](https://github.com/emdgroup/maestro/issues/116)) ([c9b0616](https://github.com/emdgroup/maestro/commit/c9b061631a3843f98f874012f85ca724946d9b6e))
- dedupe React in Vite ([4a9564c](https://github.com/emdgroup/maestro/commit/4a9564c0afaf68331031c8fc9c1e46e9cad3e7fd))
- download release artifacts across reruns ([#99](https://github.com/emdgroup/maestro/issues/99)) ([1853cda](https://github.com/emdgroup/maestro/commit/1853cda6d24d3ff753b465db834169927de618d5))
- emit replay-drained for late-mounting panels ([a0aa3c5](https://github.com/emdgroup/maestro/commit/a0aa3c5a6db60aea0f461766af2ccc1a91e5d34a))
- give release assets stable, version-free names ([#115](https://github.com/emdgroup/maestro/issues/115)) ([af46b5d](https://github.com/emdgroup/maestro/commit/af46b5dc1a7c85a56daa50976542f5f4b159253d))
- harden database schema migration ([#104](https://github.com/emdgroup/maestro/issues/104)) ([f9939bb](https://github.com/emdgroup/maestro/commit/f9939bbde35a7865e98b07fb8cc33780325db3c6))
- move macOS signing scripts to .github and fix REPO_ROOT path ([bac185c](https://github.com/emdgroup/maestro/commit/bac185cbbc98ed000c580ab640f1594113c3b087))
- navigate to plan tab when clicking plan ready card in agent stream ([e468f55](https://github.com/emdgroup/maestro/commit/e468f55b27fe5ac9520c08ce571d7c3719a33653))
- normalize collapsed session rail row height and close button timing ([92537d4](https://github.com/emdgroup/maestro/commit/92537d4ae8a9cd767bf754784ad19ac1b0b30284))
- normalize collapsed session rail row height and show group labels on hover ([d30f5e2](https://github.com/emdgroup/maestro/commit/d30f5e299bc0b8c9d7870ad42983e05724e21bf8))
- pin last user message above viewport in agent stream ([41fef73](https://github.com/emdgroup/maestro/commit/41fef73098876ca675f31656935102eb16a6fab2))
- preserve group label layout in collapsed session rail ([31ebe6b](https://github.com/emdgroup/maestro/commit/31ebe6bada4986e06b79076a5b7223802e8958da))
- prevent blank macOS startup window ([c026d58](https://github.com/emdgroup/maestro/commit/c026d58dd1fc8a0147421b11fa593be03ffea325))
- prevent sessions from staying stuck at Starting status on load ([5282a7c](https://github.com/emdgroup/maestro/commit/5282a7cceb44d84ec3a7a801e078da430c3a85a2))
- prevent silent auto-approval of plan permissions ([9fb4c97](https://github.com/emdgroup/maestro/commit/9fb4c974a1a7e4f489c2b313e8a9fbcfe221dfe7))
- render canvas DataTable rows from resolved data bindings ([56a3367](https://github.com/emdgroup/maestro/commit/56a3367d603de74cc333a51f950fd65c412b2902))
- show red dots for failed/interrupted subagents in overview ([1793d88](https://github.com/emdgroup/maestro/commit/1793d880dec9797c8c85ba1ba534ba0403a1212c))

## [0.11.2](https://github.com/emdgroup/maestro/compare/v0.11.1...v0.11.2) (2026-07-24)

### Bug Fixes

- download release artifacts across reruns ([#99](https://github.com/emdgroup/maestro/issues/99)) ([1853cda](https://github.com/emdgroup/maestro/commit/1853cda6d24d3ff753b465db834169927de618d5))

## [0.11.1](https://github.com/emdgroup/maestro/compare/v0.11.0...v0.11.1) (2026-07-23)

### Bug Fixes

- dedupe React in Vite ([4a9564c](https://github.com/emdgroup/maestro/commit/4a9564c0afaf68331031c8fc9c1e46e9cad3e7fd))
- prevent blank macOS startup window ([c026d58](https://github.com/emdgroup/maestro/commit/c026d58dd1fc8a0147421b11fa593be03ffea325))

## [0.11.0](https://github.com/emdgroup/maestro/compare/v0.10.0...v0.11.0) (2026-07-23)

### Features

- add Chart canvas component and canvas skill system ([57a1976](https://github.com/emdgroup/maestro/commit/57a197618f33043c99b87dfb1b9e1b2d5a1c54ac))
- add scatter, radar, radialBar, funnel, treemap, composed, sunburst chart types ([4b356b4](https://github.com/emdgroup/maestro/commit/4b356b4a46a3c4142ae2d78f7ea650d6cafb7b81))
- add SSH file download, search icon, and UI polish ([01b8cb2](https://github.com/emdgroup/maestro/commit/01b8cb21b35de062fb684f6f282d2e6308128766))
- add UI scale presets to Appearance settings ([9646ecb](https://github.com/emdgroup/maestro/commit/9646ecb5f6f7609ec290351c0455b70c22201dab))
- add WSL connection delete and fix connection list filtering ([181699f](https://github.com/emdgroup/maestro/commit/181699fd79e797e7484a737ee0680c445b366e29))
- redesign file tree with folder/file icons and refined hover ([eb26d68](https://github.com/emdgroup/maestro/commit/eb26d6841421c935a1c0769246fad00e9046e595))
- remove preset hint labels from appearance settings ([2f8e3f6](https://github.com/emdgroup/maestro/commit/2f8e3f69f1f9b958db76a02204275762ca0b41b9))
- rename Backlog→Planning and Ready→Queue task statuses ([300ac90](https://github.com/emdgroup/maestro/commit/300ac90f3f63049efb9607945e3ee678a90f54f3))
- show close button on session row hover ([285c809](https://github.com/emdgroup/maestro/commit/285c80962fcb7a5dcdb629fd1bf71144a866a02b))
- show History icon in empty session history state ([39d2752](https://github.com/emdgroup/maestro/commit/39d2752103341ae8266481fe674fef2bc8c43058))

### Bug Fixes

- add One Dark/Light ANSI palette and live theme switching to xterm ([486519f](https://github.com/emdgroup/maestro/commit/486519f158da8b368914f1a62b713197172fbb54))
- keep session close button vertically centered when held ([1458e7f](https://github.com/emdgroup/maestro/commit/1458e7f637ee49e58cd4614f9eeff9262aef895d))
- load artifacts outside cwd and pass sshConnectionId in overview ([3520c1f](https://github.com/emdgroup/maestro/commit/3520c1fe8861ffd48c47604c32450dd9e1299473))
- reset agent selection and filters when session history reopens ([60318d1](https://github.com/emdgroup/maestro/commit/60318d1a3ceb7ff1e282d1bbec5dd928ca4fffd0))
- show skeleton when canvas surface has no components yet ([ecff90d](https://github.com/emdgroup/maestro/commit/ecff90dfd06ff63ccbdbeb884140c078666d2c54))
- skip format/lint hook when node_modules is missing ([2d28c1d](https://github.com/emdgroup/maestro/commit/2d28c1de7603014d4590f2aabb618cb3009e40f9))
- strip nested markdown fences before remark parsing ([a9e18d0](https://github.com/emdgroup/maestro/commit/a9e18d012ae244860929d8b657b56bf4915eae61))
- suppress spurious artifact errors on SSH remote connections ([785d7f8](https://github.com/emdgroup/maestro/commit/785d7f8af91ceccaed94b61a36c18f21f759d320))
- switch xterm to WebGL renderer for consistent font alignment ([7cc2ca5](https://github.com/emdgroup/maestro/commit/7cc2ca564a11e448756d69841eb91452747e79a3))

## [0.10.0](https://github.com/emdgroup/maestro/compare/v0.9.0...v0.10.0) (2026-07-19)

### Features

- agent authentication flow with auth terminal ([c3e2dea](https://github.com/emdgroup/maestro/commit/c3e2dea138771b08bdae6795917f0d10eea7d449))
- agent authentication flow with auth terminal ([ec792b1](https://github.com/emdgroup/maestro/commit/ec792b1861e544e9a8778cd7c817fdbc128a9a71))
- agents tab UX polish — awaiting_input treatment, search collapse, side panel arch ([f5dd20b](https://github.com/emdgroup/maestro/commit/f5dd20bbcd82a0c52e412980c5cc8b803db97075))
- awaiting ring on avatar, muted hover gradient for session rows ([0667bbe](https://github.com/emdgroup/maestro/commit/0667bbeac97c97e99fb93ee1f6cfd7d80e30f89f))
- awaiting-input visual treatment — breathe overlay and ring in agent monitor ([2417b74](https://github.com/emdgroup/maestro/commit/2417b74ceaca37e34dc42a4c6c89f2a5fec81e93))
- implement ACP terminal capability ([9b0d77e](https://github.com/emdgroup/maestro/commit/9b0d77e139e9c60fb20f4488056a705d677db7e3))
- redesign Agents tab — unified chrome arch, session rail, shell parity ([e313146](https://github.com/emdgroup/maestro/commit/e313146421c2997f011d8a49e9651b0c20766726))
- show plan review state badge on Overview panel plan card ([22f2fb1](https://github.com/emdgroup/maestro/commit/22f2fb11696fcd00919d23e7207abb96db8101a5))
- support file:// links in markdown activity stream ([607c84a](https://github.com/emdgroup/maestro/commit/607c84ac2284241a218f16d76fd76973d9a95f1d))

### Bug Fixes

- constrain compose bar width to stream content width in compact mode ([315085a](https://github.com/emdgroup/maestro/commit/315085a362b929c90b3d4fcfed35fd910df748ba))
- group thought chunks by messageId across interleaved tool calls ([0ab8c5f](https://github.com/emdgroup/maestro/commit/0ab8c5f5c360bf7e577e72677c02d686ebca2c94))
- improve inline code and code block header contrast using color-mix ([c8f6a43](https://github.com/emdgroup/maestro/commit/c8f6a43c20f2d7887640125a6c704962e10e3fa3))
- increase user bubble max width to 90% ([e1cf9d2](https://github.com/emdgroup/maestro/commit/e1cf9d2fa5ce63fcfbaf29130cbf870180851a17))
- remove empty avatar rows and gaps when hiding thoughts or tool calls ([426f267](https://github.com/emdgroup/maestro/commit/426f267ec48e58feb1166a9e3640575403e032a5))
- right-align user bubbles in agent stream ([060e564](https://github.com/emdgroup/maestro/commit/060e56427bf2cc5547b74b3fd4248ad6e9a2ab45))
- support all SSH remote platforms in maestro-server deploy ([3ef19b4](https://github.com/emdgroup/maestro/commit/3ef19b47f6f6108373299782331b40e2746f9539))
- theme-aware iframe background and conditional status dot in agent monitor ([120c899](https://github.com/emdgroup/maestro/commit/120c89956079c6bccfec0e5650f14b0b91ca2094))

## [0.9.0](https://github.com/emdgroup/maestro/compare/v0.8.0...v0.9.0) (2026-07-12)

### Features

- card grid layout for WSL and container pickers ([6338e9f](https://github.com/emdgroup/maestro/commit/6338e9f5d001eb2ac4ea36a5e654b16446f6f103))
- docker/container connections, incremental DB migration, SSH auth improvements ([d2803d7](https://github.com/emdgroup/maestro/commit/d2803d76d4a31388b5f1a4e09002b2ca76ecbad4))
- implement session delete and select-all in history panel ([7d04cd2](https://github.com/emdgroup/maestro/commit/7d04cd2ce3e898f97c9622e63d93f93fed62fe18))
- improve plan panel, session UX, and checkbox indeterminate state ([e10da92](https://github.com/emdgroup/maestro/commit/e10da92d90264e790678d6d877007c12f9cd22fa))
- maestro-server PATH resolution, diff truncation, and worktree stats ([aed4096](https://github.com/emdgroup/maestro/commit/aed40966896b7243a88fab8ab0c0d78f665a5d01))
- multi-account integration support ([43245ee](https://github.com/emdgroup/maestro/commit/43245ee5ce8ac290bfce8340d1cf614b3c2ce270))
- resolve relative and data-URI images in markdown blocks ([ca2f553](https://github.com/emdgroup/maestro/commit/ca2f553ff55bcb0000c404a3b9bcb09a499bf864))

### Bug Fixes

- add missing supports_session_delete to test initializers and mock ([65a8282](https://github.com/emdgroup/maestro/commit/65a82824ed980c3404cfb0170d07cee10d01d16d))
- add tooltip to worktree select items in spawn session dialog ([a925ee0](https://github.com/emdgroup/maestro/commit/a925ee04851f79d468564dd4136b6cf0426e1f19))
- display linked badge images inline for single-row centering ([ee276e8](https://github.com/emdgroup/maestro/commit/ee276e8717b2547203dcf84caf67067c282ea842))
- handle mermaid v11 error SVG resolved as success ([02f3bf3](https://github.com/emdgroup/maestro/commit/02f3bf30da87a0f88affba892ad3eeced5de81de))
- markdown image rendering for badges, centering, and anchor links ([689df12](https://github.com/emdgroup/maestro/commit/689df12a1c6cbc9a384e1ff802f985dc3cb3c80c))
- resolve lib/bin output filename collision in Cargo ([5104882](https://github.com/emdgroup/maestro/commit/5104882fde3b8ecab019f6e60012c99c8e8e1e14))
- truncate long branch names in spawn session dialog ([36dcf53](https://github.com/emdgroup/maestro/commit/36dcf53e087e16023c6854b507f7bc71181a6601))
- truncate long branch names in spawn session dialog ([40d1c5e](https://github.com/emdgroup/maestro/commit/40d1c5e453f46d4317a27fa17f3019de9f46de01))
- truncate long branch names in worktree dropdown list ([3d3959f](https://github.com/emdgroup/maestro/commit/3d3959f8ea62ad22bc610852e43a131cd90de239))
- truncate long branch names in worktree dropdown list ([cd0b6e7](https://github.com/emdgroup/maestro/commit/cd0b6e709a790cbdcbb7df701621acde21805be4))
- truncate long branch names in worktree dropdown list ([80d6daa](https://github.com/emdgroup/maestro/commit/80d6daa47102464a32618482fc36fc3799574126))
- use CSS columns layout for overview cards and round checkbox corners ([397c036](https://github.com/emdgroup/maestro/commit/397c036cc036d1c8bd0b5a6879d027da4d303015))
- vertical alignment of badge images to middle of line box ([66b84f0](https://github.com/emdgroup/maestro/commit/66b84f0a38762841c36f2a53fa26df2a2eeff97d))

## [0.8.0](https://github.com/emdgroup/maestro/compare/v0.7.0...v0.8.0) (2026-07-09)

### Features

- add clickable [@filename](https://github.com/filename) links in user message bubbles ([ee5029c](https://github.com/emdgroup/maestro/commit/ee5029c4b911ab9459a7e4b52fe6ab21560dbdb8))
- add MessageScroller primitive and binary file reading ([b94a329](https://github.com/emdgroup/maestro/commit/b94a329f014e8a86308ac11c69ed7fc9dbe7dd89))
- graceful update UX for Linux package installs ([605d5ba](https://github.com/emdgroup/maestro/commit/605d5ba9724b6a7549713e5fd7b504ba9a12b6da))
- improve execution side panel UX and activity rendering ([ab9a2fa](https://github.com/emdgroup/maestro/commit/ab9a2fa2685ab5150684433866d8ac0cc599df61))
- lazy file browser with refresh on tab focus ([75d0ad5](https://github.com/emdgroup/maestro/commit/75d0ad553a4fc366b0d95b0b941e3f9a9cbf6300))
- multi-arch deploy, file attachment cards, remove xtask ([b27ee52](https://github.com/emdgroup/maestro/commit/b27ee52646b2ad084f747004a8223d1074df95f6))
- refactor session history to modal, extract attachment shelf, fix agent panel layout ([1f773cd](https://github.com/emdgroup/maestro/commit/1f773cdea0882b754e220ce37f7e64af83a456dd))
- upgrade shadcn/ui to base-ui and fix visual regressions ([4a8ec6a](https://github.com/emdgroup/maestro/commit/4a8ec6a23a1de43c244375066feec136e1bc72c5))

### Bug Fixes

- add clear button to file selector search and close add-tab popover on selection ([59fee40](https://github.com/emdgroup/maestro/commit/59fee40424f33dd55ea4b8ad97d742ffeb2cd7ce))
- add initialFile ref guard in ArtifactsPanel, fix RefObject imports in compose-bar ([aea5d90](https://github.com/emdgroup/maestro/commit/aea5d90039a19919f787edf011ecea703340cbab))
- **diff:** fix unified diff 50/50 column split in worktree panel ([b590c91](https://github.com/emdgroup/maestro/commit/b590c913b2db173e331fd791ae43652c9ca06758))
- fix checkbox dark mode styling, add artifact deep-link from overview ([4b410f8](https://github.com/emdgroup/maestro/commit/4b410f8f5f2b63b5dec1fc7ec7af034d56fadab1))
- fix horizontal scrollbar position in workspace file browser ([b3fedbc](https://github.com/emdgroup/maestro/commit/b3fedbc43ee0ebee2899ebdbc725e0eece2989da))
- remove dead_code allows in linear and gitlab providers ([0a5f0d7](https://github.com/emdgroup/maestro/commit/0a5f0d7290d6f128110daf6c2867a725d786a30e))
- replace sync-state-to-ref effects in zoomable-content, replace reset-on-prop effect in App ([a7606a2](https://github.com/emdgroup/maestro/commit/a7606a2c820f087ca905481dc2f17091066e73b0))
- **test:** stub missing Web Animations API in JSDOM ([b039fdc](https://github.com/emdgroup/maestro/commit/b039fdc3f73c6d2342524987fd203423e3d5427e))
- truncate long worktree names in spawn session dialog ([c9df3a1](https://github.com/emdgroup/maestro/commit/c9df3a159561fc2883c21a62c0c9a32b18b900dd))

## [0.7.0](https://github.com/emdgroup/maestro/compare/v0.6.0...v0.7.0) (2026-07-03)

### Features

- add WSL file browser, SFTP download progress, and deploy timeouts ([9f6a250](https://github.com/emdgroup/maestro/commit/9f6a2502bc3a627b416f0ab29f2c3d33a6ff4bca))

## [0.6.0](https://github.com/emdgroup/maestro/compare/v0.5.0...v0.6.0) (2026-07-03)

### Features

- add execution side panel with workspace files, artifacts, and diff tabs ([9fd9851](https://github.com/emdgroup/maestro/commit/9fd98513b4f94a16380c6149938bed8258e8d98d))
- add open-in-app for workspace and artifact files ([56e0d75](https://github.com/emdgroup/maestro/commit/56e0d756b0746be3a50eb1e9ead23735f2373ee3))
- redesign execution side panels with shared file picker and diff stats ([7247b02](https://github.com/emdgroup/maestro/commit/7247b02e365a771a6459037c0d600169044669ee))
- simplify agent connection pool and enrich execution overview ([0157e90](https://github.com/emdgroup/maestro/commit/0157e90db27538a45704619ac273267b4cd897d5))

### Bug Fixes

- eliminate connection races in maestro-server agent pool ([a3a1c45](https://github.com/emdgroup/maestro/commit/a3a1c457de1ae4233b60f0613c3b3d4774abb1de))
- route session load errors to the failing session only ([c2b88f1](https://github.com/emdgroup/maestro/commit/c2b88f127b4134306ed883353ce3e06325c4324c))
- use theme background for code blocks in file views ([ce24db6](https://github.com/emdgroup/maestro/commit/ce24db6aaf0262c05bbfba0259c2b4cd0ce879b6))

## [0.5.0](https://github.com/emdgroup/maestro/compare/v0.4.0...v0.5.0) (2026-06-29)

### Features

- add compact stream width setting for agent panel ([0820426](https://github.com/emdgroup/maestro/commit/0820426f19a0a0dd6ef393237548186cd8ccfb82))
- redesign update flow with auto-update splash screen ([c404408](https://github.com/emdgroup/maestro/commit/c404408f4cfb8c0c949a361ebf1797e6b175784b))
- show agent picker when dragging task to Ready ([9b86da9](https://github.com/emdgroup/maestro/commit/9b86da9de0b1212865cb4f5d8d54090fae8e6cfa))
- update agent registry and polish execution UI ([7b661b1](https://github.com/emdgroup/maestro/commit/7b661b12d10d58cce2c177a4e9b540dada63b414))

### Bug Fixes

- run xtask in beforeBuildCommand to bundle fresh remote binary ([73ef3e8](https://github.com/emdgroup/maestro/commit/73ef3e85cc5dbe98277c9004033d66e1d5b999cb))

## [0.4.0](https://github.com/emdgroup/maestro/compare/v0.3.0...v0.4.0) (2026-06-28)

### Features

- **38-01:** add 4 Rust IPC commands for git staging workflow ([5319d03](https://github.com/emdgroup/maestro/commit/5319d03fa488deb4a766424cc555fe46adb11190))
- **38-01:** add extractHunkPatch and countHunks to diff-utils with tests ([6dfc59f](https://github.com/emdgroup/maestro/commit/6dfc59fa739b08fb32b83d351470583fef7575d2))
- **38-02:** add 4 TanStack mutation hooks for stage/commit/discard/shelve ([6c058e8](https://github.com/emdgroup/maestro/commit/6c058e8c5ada8ca5fb78ecfc44ab282255d50c35))
- **38-02:** add file checkboxes, staging state, and commit area ([9e2f5b6](https://github.com/emdgroup/maestro/commit/9e2f5b696d830a4887a80deb45608cf1008728e4))
- **38-03:** add hunk checkboxes to DiffViewer and wire to staging state ([5aa7321](https://github.com/emdgroup/maestro/commit/5aa7321e69e6a38933236555c841f20e76f0a6f3))
- **38-03:** add Revert and Shelve action bar buttons with confirmation UI ([53d9d0d](https://github.com/emdgroup/maestro/commit/53d9d0d4342de0be167b4c0b541ff5db7090632c))
- **39-01:** add append_to_history + change SshPtyHandle.history to String ([8bf3f40](https://github.com/emdgroup/maestro/commit/8bf3f404dcc7c6f33c3e4a231c327b9896a001db))
- **39-01:** rewrite attach_terminal SSH path — live/dead split + DB persistence ([9e0e0d7](https://github.com/emdgroup/maestro/commit/9e0e0d7e4d8b74d2b5995e3445cb6bccb7ae88ea))
- **39-02:** add pty_attach_cancel to AppState + cancel token in local PTY attach/detach ([21ebd4f](https://github.com/emdgroup/maestro/commit/21ebd4f84146ef0c429448c1013b58f15c590cd2))
- **39-02:** add Tauri shutdown hook to flush live SSH PTY session histories to DB ([53a04bc](https://github.com/emdgroup/maestro/commit/53a04bc8b17db46933b289b73dc44a48b6bc4b1f))
- **40-01:** add keepalive config to open_handle and AppHandle to AppState ([c70062d](https://github.com/emdgroup/maestro/commit/c70062d593f24efc63a76491546328911a5e5c00))
- **40-01:** implement background heartbeat task with Tauri event emission and reconnection ([e05b877](https://github.com/emdgroup/maestro/commit/e05b8772624f4e2b3693f08e59323f08240b68b7))
- **40-02:** add PTY session cleanup to heartbeat task on connection loss ([3912925](https://github.com/emdgroup/maestro/commit/3912925708022a36e8870f451ccc4ff0d7d15956))
- **40-03:** add DisconnectBackdrop component and wire into App.tsx ([e6dd564](https://github.com/emdgroup/maestro/commit/e6dd564cbbc8b8a918926a7c0ad18a92255a5b94))
- **40-03:** create useConnectionHealth hook ([4088228](https://github.com/emdgroup/maestro/commit/4088228ea8e3d4f855d2f4c0e67ab240e7185b3a))
- **41-01:** create Cargo workspace root and maestro-protocol crate ([c64e308](https://github.com/emdgroup/maestro/commit/c64e3082168bb11a478f38a769aa294b22608afe))
- **41-02:** add ACP client module with MaestroAcpClient stub, session types, registry types, transport re-exports ([510112f](https://github.com/emdgroup/maestro/commit/510112fd8cc29dd3238b4f161c418cc09e7b244c))
- **41-03:** implement maestro-server binary crate skeleton ([ce30542](https://github.com/emdgroup/maestro/commit/ce30542d342064fa4839e2f352dfc70fda4b7b88))
- **42-01:** add PermitResponse variant to ServerRequest in maestro-protocol ([d27b6dd](https://github.com/emdgroup/maestro/commit/d27b6dde3dcc6ef381329e9593741b375e2433d2))
- **42-01:** create sessions.rs and client.rs with MaestroServerClient ([1eb3289](https://github.com/emdgroup/maestro/commit/1eb328919aa8cad480b7c2858952a7610f457b15))
- **42-02:** wire real stdin/stdout loop and agent spawner in maestro-server ([219d33f](https://github.com/emdgroup/maestro/commit/219d33fdb682f7702182b6de115b81a0dc46f23c))
- **43-01:** create AcpProcess struct and acp/manager.rs ([8a784d7](https://github.com/emdgroup/maestro/commit/8a784d7a16fb46b1565ca4cc92975a3b93d4c255))
- **43-01:** extend AppState with acp_sessions field ([073f004](https://github.com/emdgroup/maestro/commit/073f00438e14d8b08ef7a50a3ef447a0214ce8f0))
- **43-02:** create acp_handlers.rs with three IPC commands ([f3e573e](https://github.com/emdgroup/maestro/commit/f3e573e9d4488ebb46129483b60ecad825f22f2a))
- **43-02:** register ACP IPC commands in lib.rs and regenerate TypeScript bindings ([6e4039b](https://github.com/emdgroup/maestro/commit/6e4039bc78fd92da9d8b5b011d60a90c1851ae5d))
- **44-01:** replace generic send_to_acp_session with dedicated IPC commands ([85b75e7](https://github.com/emdgroup/maestro/commit/85b75e768949971e54768b4058dfbefb79155150))
- **44-01:** schema v11 with execution_mode/agent_id/structured_output columns ([081ca57](https://github.com/emdgroup/maestro/commit/081ca57764318a277979fe880fb0139dac472158))
- **44-02:** add periodic structured_output flush to ACP reader task ([a798d25](https://github.com/emdgroup/maestro/commit/a798d25380f474ba287a59b550ba83c1a1f58d04))
- **45-01:** extend registry types, add fetch/cache/resolve logic with tests ([98360ad](https://github.com/emdgroup/maestro/commit/98360adb4517a8c8315aa7c8e30fba9423454159))
- **45-02:** add fetch_agent_registry and resolve_agent_launch_command IPC commands ([e3fb29e](https://github.com/emdgroup/maestro/commit/e3fb29eaf043631c3add197972552e2cfb76d289))
- **45:** untracked files in diff panel, SSH status probe, ACP permission fix ([70abc25](https://github.com/emdgroup/maestro/commit/70abc25a127d8ee2a291e2e1d7389e4c244987eb))
- **46-01:** add useAgentRegistryQuery and useSpawnAcpSessionMutation hooks ([8e44de8](https://github.com/emdgroup/maestro/commit/8e44de8c453532bd30cbdb51f3d96c5b65fac071))
- **46-01:** create AgentSelectorDialog component with agent search and spawn form ([2c68c1a](https://github.com/emdgroup/maestro/commit/2c68c1a9d1a72ea6e4dc9efbbddac43dcf64f55d))
- **46-02:** add session-type badge to AgentMonitor sidebar items ([f32bdf7](https://github.com/emdgroup/maestro/commit/f32bdf76388a4baba5d9d584b79dcc0eae7b4dff))
- **46-02:** wire AgentSelectorDialog into AgentsView with Spawn Agent button ([1538988](https://github.com/emdgroup/maestro/commit/15389882acb89ea0906ffc094ada464acb60f942))
- **47-01:** add get_structured_output IPC + regen bindings + install react-markdown ([c915c2a](https://github.com/emdgroup/maestro/commit/c915c2a64a91605def0d395ad7326737cf5d74b6))
- **47-01:** define activity types, useStructuredOutputQuery, and useAcpActivity hook ([d56f8ca](https://github.com/emdgroup/maestro/commit/d56f8ca61ca8a1f0a403613ec5dfd51f501e5ecc))
- **47-02:** create activity sub-components (MessageItem, ToolCallCard, PlanPanel, AcpTerminalPanel) ([430af20](https://github.com/emdgroup/maestro/commit/430af2021c9539fe704a8274bb0ee4e2803a78f1))
- **47-02:** create AgentActivityPanel and wire ACP branch in AgentMonitor ([f39a627](https://github.com/emdgroup/maestro/commit/f39a627efdffae8ff52a03fc7a6b943f6bd78499))
- **50:** add OAuth capabilities and close out infrastructure phase ([7d3ce53](https://github.com/emdgroup/maestro/commit/7d3ce53336b67f91b5175cc42414f5f5ca04c81f))
- **51-01:** add ticketing IPC handlers and register commands ([d2f8abe](https://github.com/emdgroup/maestro/commit/d2f8abee544d908208aeb13f5049eadca1dc5ae2))
- **51-01:** TicketingConfig model and schema V16 with new task columns ([815052b](https://github.com/emdgroup/maestro/commit/815052bf0f809958f85574fee6bed9222b23af53))
- **51-02:** remove legacy import/sync code from React frontend ([1b8c91a](https://github.com/emdgroup/maestro/commit/1b8c91ab28e17a17ec5af0722a4adcefd7dab6b3))
- **51-02:** remove legacy Rust sync handlers and models ([74eef21](https://github.com/emdgroup/maestro/commit/74eef21a7a3dc984d6a9e4ad652f1a59f40ca57f))
- **52-01:** add aes-gcm, sha2, machine-uid cargo deps ([8652459](https://github.com/emdgroup/maestro/commit/865245908b2a7f50dc8a2723384063712fb61ec5))
- **52-02:** create ticketing module skeleton with StoredToken and TokenManager stubs ([8dd7292](https://github.com/emdgroup/maestro/commit/8dd72926560bbc1aff777eef228432347efdc748))
- **52-03:** implement keychain.rs with OS keyring CRUD and AES-256-GCM file fallback ([aa7ded9](https://github.com/emdgroup/maestro/commit/aa7ded965489b14ed7116a7fea1a73f681536f5e))
- **52-04:** implement TokenManager with per-project mutex guards and event emission ([42f031b](https://github.com/emdgroup/maestro/commit/42f031b1864af454b6761c61908f2286e04db0ac))
- **52-05:** wire TokenManager into AppState ([c68048c](https://github.com/emdgroup/maestro/commit/c68048ccb115b48c4692420f345eb4c378e08d8f))
- **53-01:** add 5 IPC commands for ticketing provider auth and issue fetching ([65b85e3](https://github.com/emdgroup/maestro/commit/65b85e326f131c5b8bea733fa74c39c6a9ce2683))
- **53-01:** create github.rs, gitlab.rs, forgejo.rs provider modules ([a1e1ad7](https://github.com/emdgroup/maestro/commit/a1e1ad754ed17b6c7cfbb6b8068cd92419889ac6))
- **53-01:** update ProviderConfig to 7 variants, add RemoteIssue struct ([c5c148b](https://github.com/emdgroup/maestro/commit/c5c148b4ea21a09f2a2537e933d6f1cbb0da85ac))
- **54-01:** implement Linear API client with validate_and_store, list_teams, fetch_issues ([2746db4](https://github.com/emdgroup/maestro/commit/2746db4ad62c59265733fc0d2c8e55974159abc3))
- **54-02:** implement Jira Cloud API client with ADF conversion ([2a3e8c3](https://github.com/emdgroup/maestro/commit/2a3e8c3031b6b50c2be6900ba0e981b29f4112c5))
- **54-03:** implement Azure DevOps API client module ([299430f](https://github.com/emdgroup/maestro/commit/299430f101d97f97b2410090bfa814ab0ab64354))
- **54-04:** wire Phase 54 provider modules into IPC layer ([fcf798d](https://github.com/emdgroup/maestro/commit/fcf798d4a5ba5b5fbd0d2422d7fdf3bddd3633e3))
- **55-01:** add integration model and provider-keyed keychain methods ([177f3da](https://github.com/emdgroup/maestro/commit/177f3da3a631524028c8bf212646a562fd8b0b82))
- **55-01:** create integration IPC handlers, rewrite ticketing handlers ([d2a8af3](https://github.com/emdgroup/maestro/commit/d2a8af3c58612a3130d1864c661b947d6ea079e9))
- **55-02:** add integration service, IntegrationsTab, IntegrationConnectDialog, tabbed ProjectPicker ([98d8c7c](https://github.com/emdgroup/maestro/commit/98d8c7c83ca52a24e9e8d0e52e907357176a2a18))
- **55-02:** add Ticketing card to SettingsPage with inline provider picker ([952b00f](https://github.com/emdgroup/maestro/commit/952b00f1aabaf7b79578438d890d488f84f55244))
- **55-03:** add IntegrationMissingDialog and cascade check on project open ([dbcc55d](https://github.com/emdgroup/maestro/commit/dbcc55d8c1cd8e31c0683753d77942d6860dc279))
- **55:** replace Tabs with animated nav in ProjectPicker, fix integration UI ([afb1caf](https://github.com/emdgroup/maestro/commit/afb1caf1bc5d9fc2025977804e18e8200857dc46))
- **56-01:** add priority to RemoteIssue, update provider files, add htmd ([f5d313a](https://github.com/emdgroup/maestro/commit/f5d313a1d90da1aa3fa2f3409a5c6909850d7529))
- **56-01:** implement import_tasks, update_task_from_remote, dismiss_task_change IPC commands ([2f9be15](https://github.com/emdgroup/maestro/commit/2f9be150bf3a85402c8ebd6c7777000cc799461b))
- **56-01:** regenerate TypeScript bindings with priority field and three new IPC commands ([5b36b8a](https://github.com/emdgroup/maestro/commit/5b36b8a00c6a4b63b58f903282d2f8a24d281c11))
- **56-02:** add ticketing query keys, four service hooks, Wave 0 test stubs ([a15824c](https://github.com/emdgroup/maestro/commit/a15824c433ee39096d36a2a73a27d7322de76c35))
- **56-02:** implement ImportTicketsModal + BacklogView import button + tests ([5b90318](https://github.com/emdgroup/maestro/commit/5b903182bc96ffed777ce242bfc24b25bb20bea0))
- **57-01:** add auto_approve/isolated_worktree to Task struct and TaskAttachment model ([f53f1ec](https://github.com/emdgroup/maestro/commit/f53f1ec4d5ae2a291bd3881a7e828bc1b9330dbe))
- **57-01:** bump schema to V18 with auto_approve, isolated_worktree, task_attachments ([2b0a80b](https://github.com/emdgroup/maestro/commit/2b0a80b774f69c8e0c71335fa8970f3312b6ad50))
- **57-02:** add attachment CRUD and interrupt TanStack Query hooks to task.service.ts ([3f48af4](https://github.com/emdgroup/maestro/commit/3f48af44349a117acccf55c01c37843a54ece62b))
- **57-02:** add attachment CRUD handlers and interrupt_task IPC handler ([07b0553](https://github.com/emdgroup/maestro/commit/07b0553ac60fe587d6bcb9b747f1742cc8708b96))
- **57-02:** register attachment+interrupt commands in lib.rs, regenerate bindings ([c1427c9](https://github.com/emdgroup/maestro/commit/c1427c9b950b21ce6db92d519def0e5332d11f42))
- **57:** model_override in task creation, structured BranchList, view animation refactor ([dc00683](https://github.com/emdgroup/maestro/commit/dc00683ef9c07e7296ca51067ca66d814f68d4f0))
- **58-01:** add TaskDetailScreen stub component ([7ede9a7](https://github.com/emdgroup/maestro/commit/7ede9a722d92833ed7d964aa4d5ff9e300feadde))
- **58-02:** clean App.tsx — remove pendingTask/TaskDetail flow ([917972e](https://github.com/emdgroup/maestro/commit/917972e58ccf5cb89dc887efb42de105f96768d2))
- **58-02:** simplify KanbanView — activeTaskId routing, remove sub-view machinery ([b75475e](https://github.com/emdgroup/maestro/commit/b75475eb1e45029400559505427a5021f00294b8))
- **59-01:** refactor BoardView — 5-column grid + tasks prop ([93540f3](https://github.com/emdgroup/maestro/commit/93540f3ae09f84aec904cf8e370a4fe03681a07e))
- **59-01:** wire KanbanView to pass tasks prop to BoardView ([731a394](https://github.com/emdgroup/maestro/commit/731a3946d65baca920772208bd653066e252bd10))
- **59-02:** add filter state and action bar to KanbanView ([33e8e08](https://github.com/emdgroup/maestro/commit/33e8e08983adfeab8c1d28cc89dc2e7cb5526320))
- **59-02:** delete BacklogView.tsx and its test — superseded by Backlog column ([33ebba8](https://github.com/emdgroup/maestro/commit/33ebba82d53e87635b43d17b14f9906cc6459417))
- **60-01:** add PRIORITY_COLORS map and priority dot to TaskCard metadata ([65e0dce](https://github.com/emdgroup/maestro/commit/65e0dce829cbaa9d30b3f9f76d7729302584e547))
- **60-01:** add ShieldAlert auto-approve indicator to metadata row ([d5473cb](https://github.com/emdgroup/maestro/commit/d5473cb7572024d74e9076096673ae2d39ad5c71))
- **60-01:** add worktree badge prop threaded through KanbanView → BoardView → KanbanColumn → TaskCard ([581cf61](https://github.com/emdgroup/maestro/commit/581cf61face7b054e6eed7089e5e66a2f04e3b53))
- **60-01:** restructure TaskCard layout to title / metadata / footer rows ([16a8376](https://github.com/emdgroup/maestro/commit/16a8376bfcfd5fdd1268a0c16d6d575bead19b00))
- **60-01:** wire card click to setActiveTaskId via useNavigationActions ([11dbdb4](https://github.com/emdgroup/maestro/commit/11dbdb4f2c78001854b70f6259524a0cbc26b0b2))
- **60-01:** wire inline action buttons with mutations in TaskCard footer ([6788621](https://github.com/emdgroup/maestro/commit/67886211f4805ea74fe097a76f0617ffcfdbd848))
- **61-01:** Extend create_task/update_task IPC + frontend mutation with agent_id ([f9e32d7](https://github.com/emdgroup/maestro/commit/f9e32d7383fa066290d6616af49dd764c1ba02f1))
- **61-01:** Schema V19 with agent_id column on tasks + Task model extension ([4eb3a3a](https://github.com/emdgroup/maestro/commit/4eb3a3a63a9c9115bbe052bddafbaf63185c7aad))
- **61-02:** implement CreateTaskModal with From Branch and From Issue tabs ([d615ab7](https://github.com/emdgroup/maestro/commit/d615ab71ed9f0d2d64d2fce8ba39f35e3bc8168f))
- **61-02:** wire CreateTaskModal into KanbanView, delete legacy creation components ([26de20b](https://github.com/emdgroup/maestro/commit/26de20b0872e658429333da7938b1ce110af6e30))
- **62-01:** extend update_task with labels/auto_approve/isolated_worktree; add cancel_task ([5d934a9](https://github.com/emdgroup/maestro/commit/5d934a9341440b8775f25a88dc15ceb9921bffd9))
- **62-01:** regenerate bindings; update useUpdateTask; add useCancelTaskMutation ([da6b2df](https://github.com/emdgroup/maestro/commit/da6b2df1e220e1c0c28975a8b622a013ddd6327d))
- **62-02:** delete legacy TaskDetail.tsx modal overlay ([4bf4aa1](https://github.com/emdgroup/maestro/commit/4bf4aa1d8eba53d3102a1d4cf2f79cab49fd0986))
- **62-02:** implement full TaskDetailScreen component ([5c2c8d2](https://github.com/emdgroup/maestro/commit/5c2c8d27da31f51226b5507baf9e7b0380c8bdd6))
- **63-01:** create ArchiveModal component with search, tab filters, and task navigation ([58a48e7](https://github.com/emdgroup/maestro/commit/58a48e700532e63ce96527dfd41f59f202f1c272))
- **63-01:** wire ArchiveModal into KanbanView action bar and delete ArchiveView ([d3b1f1e](https://github.com/emdgroup/maestro/commit/d3b1f1e6b85eb928e7985ab610a65e88c78f5666))
- **acp:** interactive session UI — WP1-WP6 complete ([dbaa7dc](https://github.com/emdgroup/maestro/commit/dbaa7dc6378fbffab3081e9da13ff2ebf712bc98))
- **acp:** rich markdown, model switching, file context, slash commands ([a714c85](https://github.com/emdgroup/maestro/commit/a714c850c0c8921cd198fbc42c87dc3f4496b40d))
- add clipboard image paste support in ComposeBar ([cc02c61](https://github.com/emdgroup/maestro/commit/cc02c61ce032b9a012a6d454e50e94f7a88906ea))
- add issue tracking lookup commands and settings provider form ([a423d2a](https://github.com/emdgroup/maestro/commit/a423d2af5ccad933f7ba2502c4a51c312ddac85c))
- add OAuth/ticketing deps and centered compose bar with animations ([18389de](https://github.com/emdgroup/maestro/commit/18389de4fecef40743139b67f66dbb2eeabbaa2c))
- connection loss detection ([630cea8](https://github.com/emdgroup/maestro/commit/630cea817a800fa8185eace6181f0b4453c03912))
- **maestro-server:** ACP SDK upgrade and agent registry improvements ([a4c8e91](https://github.com/emdgroup/maestro/commit/a4c8e91e4c706b152ccaa437e845cf2c581b9487))
- **phase-46:** check remote agent availability at connect time ([22e9d95](https://github.com/emdgroup/maestro/commit/22e9d957b3271eeafe64ee88b1a5422c9d7bc761))
- **phase-46:** complete agent selector spawn flow with remote ACP support ([395c9e9](https://github.com/emdgroup/maestro/commit/395c9e9c080aa9ad8bf106feb8f60eb5f8dc553d))
- **quick-260402-d3x-01:** add delete_branch param to delete_worktree IPC ([0ad92a2](https://github.com/emdgroup/maestro/commit/0ad92a2295e78ba5a9a5ec469e84403641674d90))
- **quick-260402-d3x-02:** add branch deletion checkbox to delete dialog ([db61a9b](https://github.com/emdgroup/maestro/commit/db61a9b258bd0b766f03d935352016d5c04d82d2))
- **quick-260407-eu5:** add folder tri-state checkboxes and propagate toggle to children ([9a77d38](https://github.com/emdgroup/maestro/commit/9a77d386355f6e893186db9c7093461e5394875f))
- **quick-260407-eu5:** inline hunk checkboxes with diff-native styling and full-height diff panel ([608e83b](https://github.com/emdgroup/maestro/commit/608e83b6af78f860c2c028b4214b5c1a75794f15))
- **quick-260408-cee-01:** apply terminalTheme to both terminal components ([a42b809](https://github.com/emdgroup/maestro/commit/a42b809ae636bc1f29491e5a0189129efb719aef))
- **quick-260408-cee-01:** create terminalTheme helper ([8da6785](https://github.com/emdgroup/maestro/commit/8da6785b814cc3b726407299200613ff814af13d))
- **quick-260408-s08-01:** replace branch selector with worktree selector in spawn dialog ([05310aa](https://github.com/emdgroup/maestro/commit/05310aaec4653f7ecbdbeb8939a00fa35f44b0fa))
- **quick-260408-se1-01:** add worktree_id param to spawn_interactive_execution ([32c910b](https://github.com/emdgroup/maestro/commit/32c910b245a2a48d504338b69b66824be915d181))
- **quick-260408-se1-01:** wire worktreeId through frontend to IPC ([38935df](https://github.com/emdgroup/maestro/commit/38935df2da17348e6d28b189147c228203415288))
- **quick-260408-se1:** pass worktree path directly through IPC + fix clear-screen PTY bug ([784177c](https://github.com/emdgroup/maestro/commit/784177c1022d438cb2d39c013abb6b918b090b9d))
- **quick-260409-fnx:** add session_name to execution_logs and wire through IPC ([8c69d66](https://github.com/emdgroup/maestro/commit/8c69d665e01c12de7ec1de41492b66e9268c18c1))
- **quick-260409-fnx:** rename label to sessionName in frontend, display session_name in AgentMonitor ([17a42eb](https://github.com/emdgroup/maestro/commit/17a42ebd3b96acc83ffbcd4aac7dc87ec0adffb8))
- **quick-260410-amc:** add Maestro logo to project picker brand block ([e1623f5](https://github.com/emdgroup/maestro/commit/e1623f57d279d366e73c5ccae662c48e532e9066))
- **quick-260410-awn:** add task_id/description params and named session to spawn_interactive_execution ([ada3024](https://github.com/emdgroup/maestro/commit/ada3024ab7998d8dc7f02a06b4a7bc5fac122922))
- **quick-260410-awn:** update frontend to pass task_id/description and show InProgress optimistically ([23e2473](https://github.com/emdgroup/maestro/commit/23e24739e3cf7f03c16030eace3aa9b7f2283456))
- **quick-260416-sir:** rename onDismiss to onLeaveConnection, update button label and helper text ([6c9b92a](https://github.com/emdgroup/maestro/commit/6c9b92a66c9a13ac5db4f80a79ce9b516045e2f7))
- **quick-260416-sir:** wire Leave Connection to navigate back to project picker ([37e8fae](https://github.com/emdgroup/maestro/commit/37e8fae25df822ff214fabf541008e9c71ca0205))
- reduce SSH heartbeat interval 30s → 5s for near-immediate disconnect detection ([bf480cd](https://github.com/emdgroup/maestro/commit/bf480cd057d9bebd5cd0c0460ba40a8211e9af47))
- rename origin_branch to base_branch and make it required ([04191ff](https://github.com/emdgroup/maestro/commit/04191ffd70ddd9dd7cd9e9d34c1e280d6706ea7c))
- show Leave Connection button immediately on disconnect, not only after all retries exhausted ([64ae039](https://github.com/emdgroup/maestro/commit/64ae0396ebf9bf98ca35176fe3647466092cd1cc))
- **ui:** add AgentSelector config-selector component ([0c16b3b](https://github.com/emdgroup/maestro/commit/0c16b3b6b3bdef077c51842bbac3df4a646fa539))
- **ui:** polish AgentSelector with glass styling, hover tooltip, and check mark ([a9a17ee](https://github.com/emdgroup/maestro/commit/a9a17eef0adc31ab15123e7f6cf909295a52c2c6))

### Bug Fixes

- **39-03:** move tryAttach inside rAF callback with clear-screen guard ([ff70d02](https://github.com/emdgroup/maestro/commit/ff70d02bd5c50b6628abdbfd6a6ecb869b7d3d3a))
- **39:** fix btop/streaming via drain-aware pos tracking in SSH reader ([32a718e](https://github.com/emdgroup/maestro/commit/32a718e983834cae84ef7f8c8ba760909b44ebc3))
- **39:** replay SSH history from pos=0 + guard pos&gt;hist.len() trim race ([9b5548e](https://github.com/emdgroup/maestro/commit/9b5548eaab04321b09e99afd926be98dd58e96d1))
- **40:** revise plans based on checker feedback ([80c2589](https://github.com/emdgroup/maestro/commit/80c2589f383711e826df49400549df08dfdac38e))
- **42-01:** wire mod declarations and fix ACP Error API usage in client.rs ([8fab75d](https://github.com/emdgroup/maestro/commit/8fab75ddc378ab37408428cfa591fd850160c28d))
- **42:** revise plans based on checker feedback ([a513dce](https://github.com/emdgroup/maestro/commit/a513dcedf8fd4f43089d41a94e4814662fc30b79))
- **44:** revise plans based on checker feedback ([bd623b0](https://github.com/emdgroup/maestro/commit/bd623b0bba09763da21c8bd0d701465c0185df5f))
- **45:** resolve checker issues in RESEARCH.md and VALIDATION.md ([5c15c97](https://github.com/emdgroup/maestro/commit/5c15c97d4620fcedc79e5865803f4eacff7c2690))
- **47:** revise plans based on checker feedback ([9db3189](https://github.com/emdgroup/maestro/commit/9db31894353588ef1e4a92db64975fb90df72cd4))
- **47:** revise plans based on checker feedback ([2f021b1](https://github.com/emdgroup/maestro/commit/2f021b184a5deaec8b082a77061c97223346d930))
- **53:** always delete file fallback on credential deletion ([f31cb1d](https://github.com/emdgroup/maestro/commit/f31cb1d91f046a58c53d4d8a2afb8f7d0777c180))
- **53:** clear stored token when save_ticketing_config changes provider ([14e8fc7](https://github.com/emdgroup/maestro/commit/14e8fc762548208f6d8823565bae3d4e9f651176))
- **53:** deduplicate normalize_instance_url into ticketing mod ([6b7e155](https://github.com/emdgroup/maestro/commit/6b7e155c6d5967ba860f43494800232c04662af5))
- **53:** guard zero-expiry tokens in cache check ([ccb035e](https://github.com/emdgroup/maestro/commit/ccb035e62e8e2c7521c3303c7fc0fc497f2f30fc))
- **53:** replace constant machine ID fallback with persistent random secret ([9215329](https://github.com/emdgroup/maestro/commit/9215329ae4b4eb0a010a0821898914563881f0a1))
- **53:** url-encode owner/repo in GitHub and Forgejo API paths ([7e656b2](https://github.com/emdgroup/maestro/commit/7e656b2f51eaf50e3a58076b901becfe496d146e))
- **54:** address code review security findings ([287cbff](https://github.com/emdgroup/maestro/commit/287cbffcde6e3aaa740dc54438088d44424fe916))
- **55-02:** remove jira_server from provider maps, fix implicit any in onOpenChange ([5fd0f14](https://github.com/emdgroup/maestro/commit/5fd0f14d27f2f34c14a4698667be0e9f0ea33d8b))
- **55-03:** add panel testids to ProjectPicker, update tests for tab wrapper structure ([dc005e0](https://github.com/emdgroup/maestro/commit/dc005e02f02cfd65f5cc3980064790982279703b))
- **56:** replace asChild with render prop on TooltipTrigger, inline PopoverTrigger ([da9846d](https://github.com/emdgroup/maestro/commit/da9846d8e97e59de0a94aba0eccedca748529264))
- **57:** file_size i32→i64 with BigIntExportBehavior::Number, add best-effort comment to interrupt_task ([14cd9f2](https://github.com/emdgroup/maestro/commit/14cd9f23e850128ccc1511dfa51fe89c002e6e88))
- **59:** add auto_approve + isolated_worktree fields to pre-existing test fixtures ([6fcb07b](https://github.com/emdgroup/maestro/commit/6fcb07b48a16126d4d538a303f7a67caed26aeda))
- **59:** constrain search input width to left-align action bar controls ([e100e2f](https://github.com/emdgroup/maestro/commit/e100e2f5efa5d556b870e8700988cf0afed4a0b1))
- **61:** polish CreateTaskModal UI — hover, tabs, spacing, agent ([7f76a63](https://github.com/emdgroup/maestro/commit/7f76a6387e88aaa01efe84c29d06f261cc29c1ed))
- **61:** revise Plan 02 per checker feedback ([59e5735](https://github.com/emdgroup/maestro/commit/59e5735d6a91d3e5c545225dc8a1b5e5e1104589))
- **62:** replace broken HTML5 drop handler with Tauri onDragDropEvent ([0ced10e](https://github.com/emdgroup/maestro/commit/0ced10eeba609ad9738930baad6a3f7b55d41258))
- **63:** document archive filter Cancelled intent ([5fd6d2f](https://github.com/emdgroup/maestro/commit/5fd6d2f7788d09188938f38d1bac4b9a49f0fd35))
- **63:** guard modals behind projectId !== null check in KanbanView ([fb3088f](https://github.com/emdgroup/maestro/commit/fb3088f9ed342547536ccb9f5ebf3524a7374d6d))
- **63:** implement ArchiveModal unit tests ([9ffb491](https://github.com/emdgroup/maestro/commit/9ffb49152a8804f1157c36472d227a7be1fb00dc))
- **acp:** group sessions by worktree branch in sidebar ([b9c18dd](https://github.com/emdgroup/maestro/commit/b9c18dd99430df02c477c924b6b0fe7f12f2a82e))
- **acp:** handle session/elicitation with UntypedMessage catch-all ([e333014](https://github.com/emdgroup/maestro/commit/e333014a4c0258269b12542ecb732a9b4d8ba103))
- **activity:** suppress duplicate user messages from opencode agent echo ([08dd5d8](https://github.com/emdgroup/maestro/commit/08dd5d828a7f0fc466ebd3f8b02cff2541149cd5))
- **agent-monitor:** add seen state for idle sessions, fix status dot colors ([82e5ada](https://github.com/emdgroup/maestro/commit/82e5ada52d7b821e89fb2fc85a8ba149d186386c))
- **agents:** search sessions by branch_name + rename placeholder ([fb2a172](https://github.com/emdgroup/maestro/commit/fb2a172615473cb86a6aa0e03b1bd96256ae2a37))
- always use log_id as PTY session key in AgentMonitor ([0a2a96e](https://github.com/emdgroup/maestro/commit/0a2a96ea1c4b944a8f8ad5b1009e911d517877a3))
- bundle Nerd Font, fix task read-back deadlock, drop unused worktree param ([86fdc7f](https://github.com/emdgroup/maestro/commit/86fdc7fd217fc0a45c7d4549ad43ec5a785a02d5))
- **diff-action-bar:** add loading state and error handling for file delete ([75e6532](https://github.com/emdgroup/maestro/commit/75e6532e617d5c1ea7a15eb84ea6789254424ce1))
- execute button spawns interactive session on task's worktree branch ([4db0cef](https://github.com/emdgroup/maestro/commit/4db0cefc2dadac0e49668baebab6e1020fa8c4d7))
- grow centered ComposeBar width progressively with text content ([7c11408](https://github.com/emdgroup/maestro/commit/7c11408a8b38c00a0a9ce50c37ac0d072ac44a21))
- **maestro-server:** fix stdin framing desync on Windows ([bef10c5](https://github.com/emdgroup/maestro/commit/bef10c57197d609a1e4e38f475562c11a023a29e))
- **maestro-server:** flush diagnostics via background task; fix spawn_cmd for npx/uvx agents ([a9a17ee](https://github.com/emdgroup/maestro/commit/a9a17eef0adc31ab15123e7f6cf909295a52c2c6))
- **maestro-server:** normalize registry binary paths via which ([9afac25](https://github.com/emdgroup/maestro/commit/9afac25420f23c745e7e0d3d03186f67f03ec55b))
- **maestro-server:** skip Diagnostic/Ping frames in integration test helpers ([34e68c6](https://github.com/emdgroup/maestro/commit/34e68c68077240c12cd9c4bfd2ca863e1bdfe774))
- **maestro-server:** suppress agent stderr noise, fix elicitation method name ([7b06078](https://github.com/emdgroup/maestro/commit/7b06078052eeb410416e31ce8d1234a8a101339f))
- migrate Jira Cloud to POST /search/jql, show labels on TaskCard ([9ff1089](https://github.com/emdgroup/maestro/commit/9ff1089491b59abcaac934e57ac39cdd886f90ea))
- **phase-46:** redesign agent spawn UI and fix remote ACP session support ([65c6856](https://github.com/emdgroup/maestro/commit/65c685699d696bd1d986f1366030c81eb68d621f))
- preserve session_name when reconnecting to a session ([e5b4c40](https://github.com/emdgroup/maestro/commit/e5b4c405e1f906078007a8bbf19849ce872f1ee5))
- **quick-260408-g78-01:** reconnect skips dialog and spawns directly ([dc81db5](https://github.com/emdgroup/maestro/commit/dc81db5ec8ad9db5702f9c8a81942f743946393e))
- **quick-260408-guc-01:** delete old failed session on successful reconnect ([d30a434](https://github.com/emdgroup/maestro/commit/d30a4343cb5befeddc9fb926386c9ce286e23a5d))
- **quick-260408-guc-01:** use deleteMutation instead of raw api import for session cleanup ([b6f7894](https://github.com/emdgroup/maestro/commit/b6f7894360164f9f3609aa265c2410d5b32e2934))
- **quick-260408-h39-01:** remove all eprintln! from IPC handler files ([6907384](https://github.com/emdgroup/maestro/commit/6907384d64755d7f26fc5757ab8e104407089e1c))
- **quick-260408-h39-02:** remove all eprintln! from non-IPC backend files ([b0b2a23](https://github.com/emdgroup/maestro/commit/b0b2a23ab81b47d613f5e7c12ed7186af2987522))
- **quick-260408-il9-01:** add Google Fonts and Tauri IPC allowances to CSP ([b10e8b9](https://github.com/emdgroup/maestro/commit/b10e8b9a16f18ff0ccd66f9c7e26d4bb3fb82116))
- **quick-260408-iyu-01:** replace broken handleExecute with navigate to Agents tab ([b5e7292](https://github.com/emdgroup/maestro/commit/b5e7292912cdbde3b1899a13786095de79f9dec8))
- remove auto-navigation after spawning agent session from execute button ([89a6d82](https://github.com/emdgroup/maestro/commit/89a6d82576da19d16af04e20d757b4aa28c2fe9e))
- review cleanup — forgejo/gitea auth format, Vec&lt;String&gt; args, redundant setProvider reset ([a0a4804](https://github.com/emdgroup/maestro/commit/a0a480403dfa86ee5e763cdbfff91abfb68c7cd3))
- scope active sessions to current project ([3888217](https://github.com/emdgroup/maestro/commit/3888217ea9cc7c40c7cbd5f5b4120eda0480e5db))
- **ssh:** add connection timeout and delegate reconnect to heartbeat ([ea94f7d](https://github.com/emdgroup/maestro/commit/ea94f7d2b9a24311bdf920a514680cfda8456fa8))
- **terminal:** persist SSH history on shutdown + dead session fallback after restart ([ed6781b](https://github.com/emdgroup/maestro/commit/ed6781ba11dac9d92c5ec73e2788a01736e1cff1))
- **terminal:** resolve 4 SSH terminal runtime issues ([594ccec](https://github.com/emdgroup/maestro/commit/594ccec7d5faeace7c4433170a50332dfe5db664))
- use \r (carriage return) for PTY description injection ([98da49c](https://github.com/emdgroup/maestro/commit/98da49c36b4d2a4da94631e957d5fb4692ac966f))

### Reverts

- undo quick-260408-iyu navigate-to-agents approach ([f006456](https://github.com/emdgroup/maestro/commit/f0064561ae73fdef8f564608a67330283b60222b))

## [0.3.0](https://github.com/emdgroup/maestro/compare/maestro-v0.2.1...maestro-v0.3.0) (2026-06-27)

### Features

- **38-01:** add 4 Rust IPC commands for git staging workflow ([5319d03](https://github.com/emdgroup/maestro/commit/5319d03fa488deb4a766424cc555fe46adb11190))
- **38-01:** add extractHunkPatch and countHunks to diff-utils with tests ([6dfc59f](https://github.com/emdgroup/maestro/commit/6dfc59fa739b08fb32b83d351470583fef7575d2))
- **38-02:** add 4 TanStack mutation hooks for stage/commit/discard/shelve ([6c058e8](https://github.com/emdgroup/maestro/commit/6c058e8c5ada8ca5fb78ecfc44ab282255d50c35))
- **38-02:** add file checkboxes, staging state, and commit area ([9e2f5b6](https://github.com/emdgroup/maestro/commit/9e2f5b696d830a4887a80deb45608cf1008728e4))
- **38-03:** add hunk checkboxes to DiffViewer and wire to staging state ([5aa7321](https://github.com/emdgroup/maestro/commit/5aa7321e69e6a38933236555c841f20e76f0a6f3))
- **38-03:** add Revert and Shelve action bar buttons with confirmation UI ([53d9d0d](https://github.com/emdgroup/maestro/commit/53d9d0d4342de0be167b4c0b541ff5db7090632c))
- **39-01:** add append_to_history + change SshPtyHandle.history to String ([8bf3f40](https://github.com/emdgroup/maestro/commit/8bf3f404dcc7c6f33c3e4a231c327b9896a001db))
- **39-01:** rewrite attach_terminal SSH path — live/dead split + DB persistence ([9e0e0d7](https://github.com/emdgroup/maestro/commit/9e0e0d7e4d8b74d2b5995e3445cb6bccb7ae88ea))
- **39-02:** add pty_attach_cancel to AppState + cancel token in local PTY attach/detach ([21ebd4f](https://github.com/emdgroup/maestro/commit/21ebd4f84146ef0c429448c1013b58f15c590cd2))
- **39-02:** add Tauri shutdown hook to flush live SSH PTY session histories to DB ([53a04bc](https://github.com/emdgroup/maestro/commit/53a04bc8b17db46933b289b73dc44a48b6bc4b1f))
- **40-01:** add keepalive config to open_handle and AppHandle to AppState ([c70062d](https://github.com/emdgroup/maestro/commit/c70062d593f24efc63a76491546328911a5e5c00))
- **40-01:** implement background heartbeat task with Tauri event emission and reconnection ([e05b877](https://github.com/emdgroup/maestro/commit/e05b8772624f4e2b3693f08e59323f08240b68b7))
- **40-02:** add PTY session cleanup to heartbeat task on connection loss ([3912925](https://github.com/emdgroup/maestro/commit/3912925708022a36e8870f451ccc4ff0d7d15956))
- **40-03:** add DisconnectBackdrop component and wire into App.tsx ([e6dd564](https://github.com/emdgroup/maestro/commit/e6dd564cbbc8b8a918926a7c0ad18a92255a5b94))
- **40-03:** create useConnectionHealth hook ([4088228](https://github.com/emdgroup/maestro/commit/4088228ea8e3d4f855d2f4c0e67ab240e7185b3a))
- **41-01:** create Cargo workspace root and maestro-protocol crate ([c64e308](https://github.com/emdgroup/maestro/commit/c64e3082168bb11a478f38a769aa294b22608afe))
- **41-02:** add ACP client module with MaestroAcpClient stub, session types, registry types, transport re-exports ([510112f](https://github.com/emdgroup/maestro/commit/510112fd8cc29dd3238b4f161c418cc09e7b244c))
- **41-03:** implement maestro-server binary crate skeleton ([ce30542](https://github.com/emdgroup/maestro/commit/ce30542d342064fa4839e2f352dfc70fda4b7b88))
- **42-01:** add PermitResponse variant to ServerRequest in maestro-protocol ([d27b6dd](https://github.com/emdgroup/maestro/commit/d27b6dde3dcc6ef381329e9593741b375e2433d2))
- **42-01:** create sessions.rs and client.rs with MaestroServerClient ([1eb3289](https://github.com/emdgroup/maestro/commit/1eb328919aa8cad480b7c2858952a7610f457b15))
- **42-02:** wire real stdin/stdout loop and agent spawner in maestro-server ([219d33f](https://github.com/emdgroup/maestro/commit/219d33fdb682f7702182b6de115b81a0dc46f23c))
- **43-01:** create AcpProcess struct and acp/manager.rs ([8a784d7](https://github.com/emdgroup/maestro/commit/8a784d7a16fb46b1565ca4cc92975a3b93d4c255))
- **43-01:** extend AppState with acp_sessions field ([073f004](https://github.com/emdgroup/maestro/commit/073f00438e14d8b08ef7a50a3ef447a0214ce8f0))
- **43-02:** create acp_handlers.rs with three IPC commands ([f3e573e](https://github.com/emdgroup/maestro/commit/f3e573e9d4488ebb46129483b60ecad825f22f2a))
- **43-02:** register ACP IPC commands in lib.rs and regenerate TypeScript bindings ([6e4039b](https://github.com/emdgroup/maestro/commit/6e4039bc78fd92da9d8b5b011d60a90c1851ae5d))
- **44-01:** replace generic send_to_acp_session with dedicated IPC commands ([85b75e7](https://github.com/emdgroup/maestro/commit/85b75e768949971e54768b4058dfbefb79155150))
- **44-01:** schema v11 with execution_mode/agent_id/structured_output columns ([081ca57](https://github.com/emdgroup/maestro/commit/081ca57764318a277979fe880fb0139dac472158))
- **44-02:** add periodic structured_output flush to ACP reader task ([a798d25](https://github.com/emdgroup/maestro/commit/a798d25380f474ba287a59b550ba83c1a1f58d04))
- **45-01:** extend registry types, add fetch/cache/resolve logic with tests ([98360ad](https://github.com/emdgroup/maestro/commit/98360adb4517a8c8315aa7c8e30fba9423454159))
- **45-02:** add fetch_agent_registry and resolve_agent_launch_command IPC commands ([e3fb29e](https://github.com/emdgroup/maestro/commit/e3fb29eaf043631c3add197972552e2cfb76d289))
- **45:** untracked files in diff panel, SSH status probe, ACP permission fix ([70abc25](https://github.com/emdgroup/maestro/commit/70abc25a127d8ee2a291e2e1d7389e4c244987eb))
- **46-01:** add useAgentRegistryQuery and useSpawnAcpSessionMutation hooks ([8e44de8](https://github.com/emdgroup/maestro/commit/8e44de8c453532bd30cbdb51f3d96c5b65fac071))
- **46-01:** create AgentSelectorDialog component with agent search and spawn form ([2c68c1a](https://github.com/emdgroup/maestro/commit/2c68c1a9d1a72ea6e4dc9efbbddac43dcf64f55d))
- **46-02:** add session-type badge to AgentMonitor sidebar items ([f32bdf7](https://github.com/emdgroup/maestro/commit/f32bdf76388a4baba5d9d584b79dcc0eae7b4dff))
- **46-02:** wire AgentSelectorDialog into AgentsView with Spawn Agent button ([1538988](https://github.com/emdgroup/maestro/commit/15389882acb89ea0906ffc094ada464acb60f942))
- **47-01:** add get_structured_output IPC + regen bindings + install react-markdown ([c915c2a](https://github.com/emdgroup/maestro/commit/c915c2a64a91605def0d395ad7326737cf5d74b6))
- **47-01:** define activity types, useStructuredOutputQuery, and useAcpActivity hook ([d56f8ca](https://github.com/emdgroup/maestro/commit/d56f8ca61ca8a1f0a403613ec5dfd51f501e5ecc))
- **47-02:** create activity sub-components (MessageItem, ToolCallCard, PlanPanel, AcpTerminalPanel) ([430af20](https://github.com/emdgroup/maestro/commit/430af2021c9539fe704a8274bb0ee4e2803a78f1))
- **47-02:** create AgentActivityPanel and wire ACP branch in AgentMonitor ([f39a627](https://github.com/emdgroup/maestro/commit/f39a627efdffae8ff52a03fc7a6b943f6bd78499))
- **50:** add OAuth capabilities and close out infrastructure phase ([7d3ce53](https://github.com/emdgroup/maestro/commit/7d3ce53336b67f91b5175cc42414f5f5ca04c81f))
- **51-01:** add ticketing IPC handlers and register commands ([d2f8abe](https://github.com/emdgroup/maestro/commit/d2f8abee544d908208aeb13f5049eadca1dc5ae2))
- **51-01:** TicketingConfig model and schema V16 with new task columns ([815052b](https://github.com/emdgroup/maestro/commit/815052bf0f809958f85574fee6bed9222b23af53))
- **51-02:** remove legacy import/sync code from React frontend ([1b8c91a](https://github.com/emdgroup/maestro/commit/1b8c91ab28e17a17ec5af0722a4adcefd7dab6b3))
- **51-02:** remove legacy Rust sync handlers and models ([74eef21](https://github.com/emdgroup/maestro/commit/74eef21a7a3dc984d6a9e4ad652f1a59f40ca57f))
- **52-01:** add aes-gcm, sha2, machine-uid cargo deps ([8652459](https://github.com/emdgroup/maestro/commit/865245908b2a7f50dc8a2723384063712fb61ec5))
- **52-02:** create ticketing module skeleton with StoredToken and TokenManager stubs ([8dd7292](https://github.com/emdgroup/maestro/commit/8dd72926560bbc1aff777eef228432347efdc748))
- **52-03:** implement keychain.rs with OS keyring CRUD and AES-256-GCM file fallback ([aa7ded9](https://github.com/emdgroup/maestro/commit/aa7ded965489b14ed7116a7fea1a73f681536f5e))
- **52-04:** implement TokenManager with per-project mutex guards and event emission ([42f031b](https://github.com/emdgroup/maestro/commit/42f031b1864af454b6761c61908f2286e04db0ac))
- **52-05:** wire TokenManager into AppState ([c68048c](https://github.com/emdgroup/maestro/commit/c68048ccb115b48c4692420f345eb4c378e08d8f))
- **53-01:** add 5 IPC commands for ticketing provider auth and issue fetching ([65b85e3](https://github.com/emdgroup/maestro/commit/65b85e326f131c5b8bea733fa74c39c6a9ce2683))
- **53-01:** create github.rs, gitlab.rs, forgejo.rs provider modules ([a1e1ad7](https://github.com/emdgroup/maestro/commit/a1e1ad754ed17b6c7cfbb6b8068cd92419889ac6))
- **53-01:** update ProviderConfig to 7 variants, add RemoteIssue struct ([c5c148b](https://github.com/emdgroup/maestro/commit/c5c148b4ea21a09f2a2537e933d6f1cbb0da85ac))
- **54-01:** implement Linear API client with validate_and_store, list_teams, fetch_issues ([2746db4](https://github.com/emdgroup/maestro/commit/2746db4ad62c59265733fc0d2c8e55974159abc3))
- **54-02:** implement Jira Cloud API client with ADF conversion ([2a3e8c3](https://github.com/emdgroup/maestro/commit/2a3e8c3031b6b50c2be6900ba0e981b29f4112c5))
- **54-03:** implement Azure DevOps API client module ([299430f](https://github.com/emdgroup/maestro/commit/299430f101d97f97b2410090bfa814ab0ab64354))
- **54-04:** wire Phase 54 provider modules into IPC layer ([fcf798d](https://github.com/emdgroup/maestro/commit/fcf798d4a5ba5b5fbd0d2422d7fdf3bddd3633e3))
- **55-01:** add integration model and provider-keyed keychain methods ([177f3da](https://github.com/emdgroup/maestro/commit/177f3da3a631524028c8bf212646a562fd8b0b82))
- **55-01:** create integration IPC handlers, rewrite ticketing handlers ([d2a8af3](https://github.com/emdgroup/maestro/commit/d2a8af3c58612a3130d1864c661b947d6ea079e9))
- **55-02:** add integration service, IntegrationsTab, IntegrationConnectDialog, tabbed ProjectPicker ([98d8c7c](https://github.com/emdgroup/maestro/commit/98d8c7c83ca52a24e9e8d0e52e907357176a2a18))
- **55-02:** add Ticketing card to SettingsPage with inline provider picker ([952b00f](https://github.com/emdgroup/maestro/commit/952b00f1aabaf7b79578438d890d488f84f55244))
- **55-03:** add IntegrationMissingDialog and cascade check on project open ([dbcc55d](https://github.com/emdgroup/maestro/commit/dbcc55d8c1cd8e31c0683753d77942d6860dc279))
- **55:** replace Tabs with animated nav in ProjectPicker, fix integration UI ([afb1caf](https://github.com/emdgroup/maestro/commit/afb1caf1bc5d9fc2025977804e18e8200857dc46))
- **56-01:** add priority to RemoteIssue, update provider files, add htmd ([f5d313a](https://github.com/emdgroup/maestro/commit/f5d313a1d90da1aa3fa2f3409a5c6909850d7529))
- **56-01:** implement import_tasks, update_task_from_remote, dismiss_task_change IPC commands ([2f9be15](https://github.com/emdgroup/maestro/commit/2f9be150bf3a85402c8ebd6c7777000cc799461b))
- **56-01:** regenerate TypeScript bindings with priority field and three new IPC commands ([5b36b8a](https://github.com/emdgroup/maestro/commit/5b36b8a00c6a4b63b58f903282d2f8a24d281c11))
- **56-02:** add ticketing query keys, four service hooks, Wave 0 test stubs ([a15824c](https://github.com/emdgroup/maestro/commit/a15824c433ee39096d36a2a73a27d7322de76c35))
- **56-02:** implement ImportTicketsModal + BacklogView import button + tests ([5b90318](https://github.com/emdgroup/maestro/commit/5b903182bc96ffed777ce242bfc24b25bb20bea0))
- **57-01:** add auto_approve/isolated_worktree to Task struct and TaskAttachment model ([f53f1ec](https://github.com/emdgroup/maestro/commit/f53f1ec4d5ae2a291bd3881a7e828bc1b9330dbe))
- **57-01:** bump schema to V18 with auto_approve, isolated_worktree, task_attachments ([2b0a80b](https://github.com/emdgroup/maestro/commit/2b0a80b774f69c8e0c71335fa8970f3312b6ad50))
- **57-02:** add attachment CRUD and interrupt TanStack Query hooks to task.service.ts ([3f48af4](https://github.com/emdgroup/maestro/commit/3f48af44349a117acccf55c01c37843a54ece62b))
- **57-02:** add attachment CRUD handlers and interrupt_task IPC handler ([07b0553](https://github.com/emdgroup/maestro/commit/07b0553ac60fe587d6bcb9b747f1742cc8708b96))
- **57-02:** register attachment+interrupt commands in lib.rs, regenerate bindings ([c1427c9](https://github.com/emdgroup/maestro/commit/c1427c9b950b21ce6db92d519def0e5332d11f42))
- **57:** model_override in task creation, structured BranchList, view animation refactor ([dc00683](https://github.com/emdgroup/maestro/commit/dc00683ef9c07e7296ca51067ca66d814f68d4f0))
- **58-01:** add TaskDetailScreen stub component ([7ede9a7](https://github.com/emdgroup/maestro/commit/7ede9a722d92833ed7d964aa4d5ff9e300feadde))
- **58-02:** clean App.tsx — remove pendingTask/TaskDetail flow ([917972e](https://github.com/emdgroup/maestro/commit/917972e58ccf5cb89dc887efb42de105f96768d2))
- **58-02:** simplify KanbanView — activeTaskId routing, remove sub-view machinery ([b75475e](https://github.com/emdgroup/maestro/commit/b75475eb1e45029400559505427a5021f00294b8))
- **59-01:** refactor BoardView — 5-column grid + tasks prop ([93540f3](https://github.com/emdgroup/maestro/commit/93540f3ae09f84aec904cf8e370a4fe03681a07e))
- **59-01:** wire KanbanView to pass tasks prop to BoardView ([731a394](https://github.com/emdgroup/maestro/commit/731a3946d65baca920772208bd653066e252bd10))
- **59-02:** add filter state and action bar to KanbanView ([33e8e08](https://github.com/emdgroup/maestro/commit/33e8e08983adfeab8c1d28cc89dc2e7cb5526320))
- **59-02:** delete BacklogView.tsx and its test — superseded by Backlog column ([33ebba8](https://github.com/emdgroup/maestro/commit/33ebba82d53e87635b43d17b14f9906cc6459417))
- **60-01:** add PRIORITY_COLORS map and priority dot to TaskCard metadata ([65e0dce](https://github.com/emdgroup/maestro/commit/65e0dce829cbaa9d30b3f9f76d7729302584e547))
- **60-01:** add ShieldAlert auto-approve indicator to metadata row ([d5473cb](https://github.com/emdgroup/maestro/commit/d5473cb7572024d74e9076096673ae2d39ad5c71))
- **60-01:** add worktree badge prop threaded through KanbanView → BoardView → KanbanColumn → TaskCard ([581cf61](https://github.com/emdgroup/maestro/commit/581cf61face7b054e6eed7089e5e66a2f04e3b53))
- **60-01:** restructure TaskCard layout to title / metadata / footer rows ([16a8376](https://github.com/emdgroup/maestro/commit/16a8376bfcfd5fdd1268a0c16d6d575bead19b00))
- **60-01:** wire card click to setActiveTaskId via useNavigationActions ([11dbdb4](https://github.com/emdgroup/maestro/commit/11dbdb4f2c78001854b70f6259524a0cbc26b0b2))
- **60-01:** wire inline action buttons with mutations in TaskCard footer ([6788621](https://github.com/emdgroup/maestro/commit/67886211f4805ea74fe097a76f0617ffcfdbd848))
- **61-01:** Extend create_task/update_task IPC + frontend mutation with agent_id ([f9e32d7](https://github.com/emdgroup/maestro/commit/f9e32d7383fa066290d6616af49dd764c1ba02f1))
- **61-01:** Schema V19 with agent_id column on tasks + Task model extension ([4eb3a3a](https://github.com/emdgroup/maestro/commit/4eb3a3a63a9c9115bbe052bddafbaf63185c7aad))
- **61-02:** implement CreateTaskModal with From Branch and From Issue tabs ([d615ab7](https://github.com/emdgroup/maestro/commit/d615ab71ed9f0d2d64d2fce8ba39f35e3bc8168f))
- **61-02:** wire CreateTaskModal into KanbanView, delete legacy creation components ([26de20b](https://github.com/emdgroup/maestro/commit/26de20b0872e658429333da7938b1ce110af6e30))
- **62-01:** extend update_task with labels/auto_approve/isolated_worktree; add cancel_task ([5d934a9](https://github.com/emdgroup/maestro/commit/5d934a9341440b8775f25a88dc15ceb9921bffd9))
- **62-01:** regenerate bindings; update useUpdateTask; add useCancelTaskMutation ([da6b2df](https://github.com/emdgroup/maestro/commit/da6b2df1e220e1c0c28975a8b622a013ddd6327d))
- **62-02:** delete legacy TaskDetail.tsx modal overlay ([4bf4aa1](https://github.com/emdgroup/maestro/commit/4bf4aa1d8eba53d3102a1d4cf2f79cab49fd0986))
- **62-02:** implement full TaskDetailScreen component ([5c2c8d2](https://github.com/emdgroup/maestro/commit/5c2c8d27da31f51226b5507baf9e7b0380c8bdd6))
- **63-01:** create ArchiveModal component with search, tab filters, and task navigation ([58a48e7](https://github.com/emdgroup/maestro/commit/58a48e700532e63ce96527dfd41f59f202f1c272))
- **63-01:** wire ArchiveModal into KanbanView action bar and delete ArchiveView ([d3b1f1e](https://github.com/emdgroup/maestro/commit/d3b1f1e6b85eb928e7985ab610a65e88c78f5666))
- **acp:** interactive session UI — WP1-WP6 complete ([dbaa7dc](https://github.com/emdgroup/maestro/commit/dbaa7dc6378fbffab3081e9da13ff2ebf712bc98))
- **acp:** rich markdown, model switching, file context, slash commands ([a714c85](https://github.com/emdgroup/maestro/commit/a714c850c0c8921cd198fbc42c87dc3f4496b40d))
- add clipboard image paste support in ComposeBar ([cc02c61](https://github.com/emdgroup/maestro/commit/cc02c61ce032b9a012a6d454e50e94f7a88906ea))
- add issue tracking lookup commands and settings provider form ([a423d2a](https://github.com/emdgroup/maestro/commit/a423d2af5ccad933f7ba2502c4a51c312ddac85c))
- add OAuth/ticketing deps and centered compose bar with animations ([18389de](https://github.com/emdgroup/maestro/commit/18389de4fecef40743139b67f66dbb2eeabbaa2c))
- connection loss detection ([630cea8](https://github.com/emdgroup/maestro/commit/630cea817a800fa8185eace6181f0b4453c03912))
- **maestro-server:** ACP SDK upgrade and agent registry improvements ([a4c8e91](https://github.com/emdgroup/maestro/commit/a4c8e91e4c706b152ccaa437e845cf2c581b9487))
- **phase-46:** check remote agent availability at connect time ([22e9d95](https://github.com/emdgroup/maestro/commit/22e9d957b3271eeafe64ee88b1a5422c9d7bc761))
- **phase-46:** complete agent selector spawn flow with remote ACP support ([395c9e9](https://github.com/emdgroup/maestro/commit/395c9e9c080aa9ad8bf106feb8f60eb5f8dc553d))
- **quick-260402-ctz-01:** add viewMode state and group/grid toggle button to WorktreesView ([1003004](https://github.com/emdgroup/maestro/commit/10030047c56e7dc4d9c054945d10ca52c8057c8e))
- **quick-260402-ctz-02:** render flat grid mode in WorktreeCardGrid ([65af374](https://github.com/emdgroup/maestro/commit/65af374c27ab8b3b9329deaade9694b85667f12e))
- **quick-260402-d3x-01:** add delete_branch param to delete_worktree IPC ([0ad92a2](https://github.com/emdgroup/maestro/commit/0ad92a2295e78ba5a9a5ec469e84403641674d90))
- **quick-260402-d3x-02:** add branch deletion checkbox to delete dialog ([db61a9b](https://github.com/emdgroup/maestro/commit/db61a9b258bd0b766f03d935352016d5c04d82d2))
- **quick-260407-eu5:** add folder tri-state checkboxes and propagate toggle to children ([9a77d38](https://github.com/emdgroup/maestro/commit/9a77d386355f6e893186db9c7093461e5394875f))
- **quick-260407-eu5:** inline hunk checkboxes with diff-native styling and full-height diff panel ([608e83b](https://github.com/emdgroup/maestro/commit/608e83b6af78f860c2c028b4214b5c1a75794f15))
- **quick-260408-cee-01:** apply terminalTheme to both terminal components ([a42b809](https://github.com/emdgroup/maestro/commit/a42b809ae636bc1f29491e5a0189129efb719aef))
- **quick-260408-cee-01:** create terminalTheme helper ([8da6785](https://github.com/emdgroup/maestro/commit/8da6785b814cc3b726407299200613ff814af13d))
- **quick-260408-s08-01:** replace branch selector with worktree selector in spawn dialog ([05310aa](https://github.com/emdgroup/maestro/commit/05310aaec4653f7ecbdbeb8939a00fa35f44b0fa))
- **quick-260408-se1-01:** add worktree_id param to spawn_interactive_execution ([32c910b](https://github.com/emdgroup/maestro/commit/32c910b245a2a48d504338b69b66824be915d181))
- **quick-260408-se1-01:** wire worktreeId through frontend to IPC ([38935df](https://github.com/emdgroup/maestro/commit/38935df2da17348e6d28b189147c228203415288))
- **quick-260408-se1:** pass worktree path directly through IPC + fix clear-screen PTY bug ([784177c](https://github.com/emdgroup/maestro/commit/784177c1022d438cb2d39c013abb6b918b090b9d))
- **quick-260409-fnx:** add session_name to execution_logs and wire through IPC ([8c69d66](https://github.com/emdgroup/maestro/commit/8c69d665e01c12de7ec1de41492b66e9268c18c1))
- **quick-260409-fnx:** rename label to sessionName in frontend, display session_name in AgentMonitor ([17a42eb](https://github.com/emdgroup/maestro/commit/17a42ebd3b96acc83ffbcd4aac7dc87ec0adffb8))
- **quick-260410-amc:** add Maestro logo to project picker brand block ([e1623f5](https://github.com/emdgroup/maestro/commit/e1623f57d279d366e73c5ccae662c48e532e9066))
- **quick-260410-awn:** add task_id/description params and named session to spawn_interactive_execution ([ada3024](https://github.com/emdgroup/maestro/commit/ada3024ab7998d8dc7f02a06b4a7bc5fac122922))
- **quick-260410-awn:** update frontend to pass task_id/description and show InProgress optimistically ([23e2473](https://github.com/emdgroup/maestro/commit/23e24739e3cf7f03c16030eace3aa9b7f2283456))
- **quick-260416-sir:** rename onDismiss to onLeaveConnection, update button label and helper text ([6c9b92a](https://github.com/emdgroup/maestro/commit/6c9b92a66c9a13ac5db4f80a79ce9b516045e2f7))
- **quick-260416-sir:** wire Leave Connection to navigate back to project picker ([37e8fae](https://github.com/emdgroup/maestro/commit/37e8fae25df822ff214fabf541008e9c71ca0205))
- reduce SSH heartbeat interval 30s → 5s for near-immediate disconnect detection ([bf480cd](https://github.com/emdgroup/maestro/commit/bf480cd057d9bebd5cd0c0460ba40a8211e9af47))
- rename origin_branch to base_branch and make it required ([04191ff](https://github.com/emdgroup/maestro/commit/04191ffd70ddd9dd7cd9e9d34c1e280d6706ea7c))
- show Leave Connection button immediately on disconnect, not only after all retries exhausted ([64ae039](https://github.com/emdgroup/maestro/commit/64ae0396ebf9bf98ca35176fe3647466092cd1cc))
- **ui:** add AgentSelector config-selector component ([0c16b3b](https://github.com/emdgroup/maestro/commit/0c16b3b6b3bdef077c51842bbac3df4a646fa539))
- **ui:** polish AgentSelector with glass styling, hover tooltip, and check mark ([a9a17ee](https://github.com/emdgroup/maestro/commit/a9a17eef0adc31ab15123e7f6cf909295a52c2c6))

### Bug Fixes

- **39-03:** move tryAttach inside rAF callback with clear-screen guard ([ff70d02](https://github.com/emdgroup/maestro/commit/ff70d02bd5c50b6628abdbfd6a6ecb869b7d3d3a))
- **39:** fix btop/streaming via drain-aware pos tracking in SSH reader ([32a718e](https://github.com/emdgroup/maestro/commit/32a718e983834cae84ef7f8c8ba760909b44ebc3))
- **39:** replay SSH history from pos=0 + guard pos&gt;hist.len() trim race ([9b5548e](https://github.com/emdgroup/maestro/commit/9b5548eaab04321b09e99afd926be98dd58e96d1))
- **40:** revise plans based on checker feedback ([80c2589](https://github.com/emdgroup/maestro/commit/80c2589f383711e826df49400549df08dfdac38e))
- **42-01:** wire mod declarations and fix ACP Error API usage in client.rs ([8fab75d](https://github.com/emdgroup/maestro/commit/8fab75ddc378ab37408428cfa591fd850160c28d))
- **42:** revise plans based on checker feedback ([a513dce](https://github.com/emdgroup/maestro/commit/a513dcedf8fd4f43089d41a94e4814662fc30b79))
- **44:** revise plans based on checker feedback ([bd623b0](https://github.com/emdgroup/maestro/commit/bd623b0bba09763da21c8bd0d701465c0185df5f))
- **45:** resolve checker issues in RESEARCH.md and VALIDATION.md ([5c15c97](https://github.com/emdgroup/maestro/commit/5c15c97d4620fcedc79e5865803f4eacff7c2690))
- **47:** revise plans based on checker feedback ([9db3189](https://github.com/emdgroup/maestro/commit/9db31894353588ef1e4a92db64975fb90df72cd4))
- **47:** revise plans based on checker feedback ([2f021b1](https://github.com/emdgroup/maestro/commit/2f021b184a5deaec8b082a77061c97223346d930))
- **53:** always delete file fallback on credential deletion ([f31cb1d](https://github.com/emdgroup/maestro/commit/f31cb1d91f046a58c53d4d8a2afb8f7d0777c180))
- **53:** clear stored token when save_ticketing_config changes provider ([14e8fc7](https://github.com/emdgroup/maestro/commit/14e8fc762548208f6d8823565bae3d4e9f651176))
- **53:** deduplicate normalize_instance_url into ticketing mod ([6b7e155](https://github.com/emdgroup/maestro/commit/6b7e155c6d5967ba860f43494800232c04662af5))
- **53:** guard zero-expiry tokens in cache check ([ccb035e](https://github.com/emdgroup/maestro/commit/ccb035e62e8e2c7521c3303c7fc0fc497f2f30fc))
- **53:** replace constant machine ID fallback with persistent random secret ([9215329](https://github.com/emdgroup/maestro/commit/9215329ae4b4eb0a010a0821898914563881f0a1))
- **53:** url-encode owner/repo in GitHub and Forgejo API paths ([7e656b2](https://github.com/emdgroup/maestro/commit/7e656b2f51eaf50e3a58076b901becfe496d146e))
- **54:** address code review security findings ([287cbff](https://github.com/emdgroup/maestro/commit/287cbffcde6e3aaa740dc54438088d44424fe916))
- **55-02:** remove jira_server from provider maps, fix implicit any in onOpenChange ([5fd0f14](https://github.com/emdgroup/maestro/commit/5fd0f14d27f2f34c14a4698667be0e9f0ea33d8b))
- **55-03:** add panel testids to ProjectPicker, update tests for tab wrapper structure ([dc005e0](https://github.com/emdgroup/maestro/commit/dc005e02f02cfd65f5cc3980064790982279703b))
- **56:** replace asChild with render prop on TooltipTrigger, inline PopoverTrigger ([da9846d](https://github.com/emdgroup/maestro/commit/da9846d8e97e59de0a94aba0eccedca748529264))
- **57:** file_size i32→i64 with BigIntExportBehavior::Number, add best-effort comment to interrupt_task ([14cd9f2](https://github.com/emdgroup/maestro/commit/14cd9f23e850128ccc1511dfa51fe89c002e6e88))
- **59:** add auto_approve + isolated_worktree fields to pre-existing test fixtures ([6fcb07b](https://github.com/emdgroup/maestro/commit/6fcb07b48a16126d4d538a303f7a67caed26aeda))
- **59:** constrain search input width to left-align action bar controls ([e100e2f](https://github.com/emdgroup/maestro/commit/e100e2f5efa5d556b870e8700988cf0afed4a0b1))
- **61:** polish CreateTaskModal UI — hover, tabs, spacing, agent ([7f76a63](https://github.com/emdgroup/maestro/commit/7f76a6387e88aaa01efe84c29d06f261cc29c1ed))
- **61:** revise Plan 02 per checker feedback ([59e5735](https://github.com/emdgroup/maestro/commit/59e5735d6a91d3e5c545225dc8a1b5e5e1104589))
- **62:** replace broken HTML5 drop handler with Tauri onDragDropEvent ([0ced10e](https://github.com/emdgroup/maestro/commit/0ced10eeba609ad9738930baad6a3f7b55d41258))
- **63:** document archive filter Cancelled intent ([5fd6d2f](https://github.com/emdgroup/maestro/commit/5fd6d2f7788d09188938f38d1bac4b9a49f0fd35))
- **63:** guard modals behind projectId !== null check in KanbanView ([fb3088f](https://github.com/emdgroup/maestro/commit/fb3088f9ed342547536ccb9f5ebf3524a7374d6d))
- **63:** implement ArchiveModal unit tests ([9ffb491](https://github.com/emdgroup/maestro/commit/9ffb49152a8804f1157c36472d227a7be1fb00dc))
- **acp:** group sessions by worktree branch in sidebar ([b9c18dd](https://github.com/emdgroup/maestro/commit/b9c18dd99430df02c477c924b6b0fe7f12f2a82e))
- **acp:** handle session/elicitation with UntypedMessage catch-all ([e333014](https://github.com/emdgroup/maestro/commit/e333014a4c0258269b12542ecb732a9b4d8ba103))
- **activity:** suppress duplicate user messages from opencode agent echo ([08dd5d8](https://github.com/emdgroup/maestro/commit/08dd5d828a7f0fc466ebd3f8b02cff2541149cd5))
- **agent-monitor:** add seen state for idle sessions, fix status dot colors ([82e5ada](https://github.com/emdgroup/maestro/commit/82e5ada52d7b821e89fb2fc85a8ba149d186386c))
- **agents:** search sessions by branch_name + rename placeholder ([fb2a172](https://github.com/emdgroup/maestro/commit/fb2a172615473cb86a6aa0e03b1bd96256ae2a37))
- always use log_id as PTY session key in AgentMonitor ([0a2a96e](https://github.com/emdgroup/maestro/commit/0a2a96ea1c4b944a8f8ad5b1009e911d517877a3))
- bundle Nerd Font, fix task read-back deadlock, drop unused worktree param ([86fdc7f](https://github.com/emdgroup/maestro/commit/86fdc7fd217fc0a45c7d4549ad43ec5a785a02d5))
- **diff-action-bar:** add loading state and error handling for file delete ([75e6532](https://github.com/emdgroup/maestro/commit/75e6532e617d5c1ea7a15eb84ea6789254424ce1))
- execute button spawns interactive session on task's worktree branch ([4db0cef](https://github.com/emdgroup/maestro/commit/4db0cefc2dadac0e49668baebab6e1020fa8c4d7))
- grow centered ComposeBar width progressively with text content ([7c11408](https://github.com/emdgroup/maestro/commit/7c11408a8b38c00a0a9ce50c37ac0d072ac44a21))
- **maestro-server:** fix stdin framing desync on Windows ([bef10c5](https://github.com/emdgroup/maestro/commit/bef10c57197d609a1e4e38f475562c11a023a29e))
- **maestro-server:** flush diagnostics via background task; fix spawn_cmd for npx/uvx agents ([a9a17ee](https://github.com/emdgroup/maestro/commit/a9a17eef0adc31ab15123e7f6cf909295a52c2c6))
- **maestro-server:** normalize registry binary paths via which ([9afac25](https://github.com/emdgroup/maestro/commit/9afac25420f23c745e7e0d3d03186f67f03ec55b))
- **maestro-server:** skip Diagnostic/Ping frames in integration test helpers ([34e68c6](https://github.com/emdgroup/maestro/commit/34e68c68077240c12cd9c4bfd2ca863e1bdfe774))
- **maestro-server:** suppress agent stderr noise, fix elicitation method name ([7b06078](https://github.com/emdgroup/maestro/commit/7b06078052eeb410416e31ce8d1234a8a101339f))
- migrate Jira Cloud to POST /search/jql, show labels on TaskCard ([9ff1089](https://github.com/emdgroup/maestro/commit/9ff1089491b59abcaac934e57ac39cdd886f90ea))
- **phase-46:** redesign agent spawn UI and fix remote ACP session support ([65c6856](https://github.com/emdgroup/maestro/commit/65c685699d696bd1d986f1366030c81eb68d621f))
- preserve session_name when reconnecting to a session ([e5b4c40](https://github.com/emdgroup/maestro/commit/e5b4c405e1f906078007a8bbf19849ce872f1ee5))
- **quick-260408-g78-01:** reconnect skips dialog and spawns directly ([dc81db5](https://github.com/emdgroup/maestro/commit/dc81db5ec8ad9db5702f9c8a81942f743946393e))
- **quick-260408-guc-01:** delete old failed session on successful reconnect ([d30a434](https://github.com/emdgroup/maestro/commit/d30a4343cb5befeddc9fb926386c9ce286e23a5d))
- **quick-260408-guc-01:** use deleteMutation instead of raw api import for session cleanup ([b6f7894](https://github.com/emdgroup/maestro/commit/b6f7894360164f9f3609aa265c2410d5b32e2934))
- **quick-260408-h39-01:** remove all eprintln! from IPC handler files ([6907384](https://github.com/emdgroup/maestro/commit/6907384d64755d7f26fc5757ab8e104407089e1c))
- **quick-260408-h39-02:** remove all eprintln! from non-IPC backend files ([b0b2a23](https://github.com/emdgroup/maestro/commit/b0b2a23ab81b47d613f5e7c12ed7186af2987522))
- **quick-260408-il9-01:** add Google Fonts and Tauri IPC allowances to CSP ([b10e8b9](https://github.com/emdgroup/maestro/commit/b10e8b9a16f18ff0ccd66f9c7e26d4bb3fb82116))
- **quick-260408-iyu-01:** replace broken handleExecute with navigate to Agents tab ([b5e7292](https://github.com/emdgroup/maestro/commit/b5e7292912cdbde3b1899a13786095de79f9dec8))
- remove auto-navigation after spawning agent session from execute button ([89a6d82](https://github.com/emdgroup/maestro/commit/89a6d82576da19d16af04e20d757b4aa28c2fe9e))
- review cleanup — forgejo/gitea auth format, Vec&lt;String&gt; args, redundant setProvider reset ([a0a4804](https://github.com/emdgroup/maestro/commit/a0a480403dfa86ee5e763cdbfff91abfb68c7cd3))
- scope active sessions to current project ([3888217](https://github.com/emdgroup/maestro/commit/3888217ea9cc7c40c7cbd5f5b4120eda0480e5db))
- **ssh:** add connection timeout and delegate reconnect to heartbeat ([ea94f7d](https://github.com/emdgroup/maestro/commit/ea94f7d2b9a24311bdf920a514680cfda8456fa8))
- **terminal:** persist SSH history on shutdown + dead session fallback after restart ([ed6781b](https://github.com/emdgroup/maestro/commit/ed6781ba11dac9d92c5ec73e2788a01736e1cff1))
- **terminal:** resolve 4 SSH terminal runtime issues ([594ccec](https://github.com/emdgroup/maestro/commit/594ccec7d5faeace7c4433170a50332dfe5db664))
- use \r (carriage return) for PTY description injection ([98da49c](https://github.com/emdgroup/maestro/commit/98da49c36b4d2a4da94631e957d5fb4692ac966f))

### Reverts

- undo quick-260408-iyu navigate-to-agents approach ([f006456](https://github.com/emdgroup/maestro/commit/f0064561ae73fdef8f564608a67330283b60222b))
