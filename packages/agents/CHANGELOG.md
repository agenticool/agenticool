# Changelog

## [0.4.0](https://github.com/agenticool/agenticool/compare/agents-v0.3.0...agents-v0.4.0) (2026-12-31)


### Features

* **agents:** add a stateless stacking subagent ([#121](https://github.com/agenticool/agenticool/issues/121)) ([c062f4f](https://github.com/agenticool/agenticool/commit/c062f4f1749493cda9c70bc34a9b070da6ca5480))


### Bug Fixes

* **agents:** reuse verified facts at implementer startup ([#119](https://github.com/agenticool/agenticool/issues/119)) ([73e23b6](https://github.com/agenticool/agenticool/commit/73e23b63d05ed34066f32e488f969ad0a616c10a))
* **agents:** use compact queue output for sequential dispatch ([#120](https://github.com/agenticool/agenticool/issues/120)) ([7234d55](https://github.com/agenticool/agenticool/commit/7234d55aae38363ecfe59e965494bb809e9e4571))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @agenticool/core bumped from ^0.3.0 to ^0.4.0

## [0.3.0](https://github.com/agenticool/agenticool/compare/agents-v0.2.0...agents-v0.3.0) (2026-12-25)


### Features

* **agents:** add instruction migration skill ([#108](https://github.com/agenticool/agenticool/issues/108)) ([1e8f5fe](https://github.com/agenticool/agenticool/commit/1e8f5fe4535cf9f1efb902971c29ed9cce5c80db))
* **agents:** follow rolling runtime model defaults ([#110](https://github.com/agenticool/agenticool/issues/110)) ([ec58665](https://github.com/agenticool/agenticool/commit/ec58665688f63fc0a36cb6a56576de611f557727))
* **dispatch:** add opt-in delivery worktree cleanup ([#117](https://github.com/agenticool/agenticool/issues/117)) ([449f29c](https://github.com/agenticool/agenticool/commit/449f29c2a7dad913708a2d7fb4f74e380e97a293))


### Bug Fixes

* **agents:** bound review context and preserve report access ([#114](https://github.com/agenticool/agenticool/issues/114)) ([40b37fc](https://github.com/agenticool/agenticool/commit/40b37fc6e425b3fed218a83c599427c88abe5eb3))
* **agents:** require consent before software installs ([#116](https://github.com/agenticool/agenticool/issues/116)) ([5d95419](https://github.com/agenticool/agenticool/commit/5d9541904d472c5c4916d8a69c15378a21a25fad))
* **agents:** send grouping evidence to specification triage ([#115](https://github.com/agenticool/agenticool/issues/115)) ([68ec5db](https://github.com/agenticool/agenticool/commit/68ec5db20369ae5a242fcaeac95d03e07ec6d6f2))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @agenticool/core bumped from ^0.2.0 to ^0.3.0

## [0.2.0](https://github.com/agenticool/agenticool/compare/agents-v0.1.1...agents-v0.2.0) (2026-12-25)


### ⚠ BREAKING CHANGES

* **agents:** remove project board management ([#82](https://github.com/agenticool/agenticool/issues/82))

### Features

* **agents:** bundle standalone freshness action ([#90](https://github.com/agenticool/agenticool/issues/90)) ([bf2ab83](https://github.com/agenticool/agenticool/commit/bf2ab8367ece287125f2d093818fc6a4b71f9ac2))
* **agents:** initialize shared agent rules and tool pointers ([#92](https://github.com/agenticool/agenticool/issues/92)) ([115f399](https://github.com/agenticool/agenticool/commit/115f399f84cf1bc43274d8b7d176af2ef189e6ca))
* **agents:** remove project board management ([#82](https://github.com/agenticool/agenticool/issues/82)) ([70b58e0](https://github.com/agenticool/agenticool/commit/70b58e0381efa880446eca9b0c8d1b0a7e5a4be5))
* **dispatch:** reconcile container issues with GITHUB_TOKEN ([#81](https://github.com/agenticool/agenticool/issues/81)) ([02096a6](https://github.com/agenticool/agenticool/commit/02096a64a6c760af7a09ba16646e56f1467cef67))


### Bug Fixes

* **agents:** use Codex CLI managed worktrees for delivery ([#107](https://github.com/agenticool/agenticool/issues/107)) ([42ecd54](https://github.com/agenticool/agenticool/commit/42ecd541316fbee6074c4208c9d0214f5c6fb882))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @agenticool/core bumped from ^0.1.1 to ^0.2.0

## [0.1.1](https://github.com/agenticool/agenticool/compare/agents-v0.1.0...agents-v0.1.1) (2026-10-30)


### Tests

* **repository:** replace consumer-repository fixtures with neutral samples ([#67](https://github.com/agenticool/agenticool/issues/67)) ([6a628d1](https://github.com/agenticool/agenticool/commit/6a628d12a583e285d15d06afb5c5cfdc161fda3e))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @agenticool/board bumped from ^0.1.0 to ^0.1.1
    * @agenticool/core bumped from ^0.1.0 to ^0.1.1

## 0.1.0 (2026-10-30)


### Features

* **agents:** add the shared agent sources, the generator with local sources and includes, and publish-review ([#36](https://github.com/agenticool/agenticool/issues/36)) ([28de2ba](https://github.com/agenticool/agenticool/commit/28de2ba9b16ce702066b25337750195dcd8273e5))
* **agents:** make the monorepo consume its own agents, tracker files, and workflow lint ([#45](https://github.com/agenticool/agenticool/issues/45)) ([00870e0](https://github.com/agenticool/agenticool/commit/00870e084bf78bd7b953c7d7916bb0c747a8445a))
* **agents:** move the workflow naming, Status, and dependency rules agents need into synced files ([#44](https://github.com/agenticool/agenticool/issues/44)) ([dcbb8ba](https://github.com/agenticool/agenticool/commit/dcbb8ba1922d7eaf61c26cde1ee16b48f1ac5306))
* **agents:** read infrastructure account-check paths from the binding ([#50](https://github.com/agenticool/agenticool/issues/50)) ([1e64eef](https://github.com/agenticool/agenticool/commit/1e64eefd734cfe87627351616df934e3e6303da3))
* **agents:** run the spec commands from the spec-to-issues skill ([#43](https://github.com/agenticool/agenticool/issues/43)) ([c1483b3](https://github.com/agenticool/agenticool/commit/c1483b39359876c2e2baf4607a1055518adc5e22))
* **agents:** stop delivery when another worktree has the target branch checked out ([#38](https://github.com/agenticool/agenticool/issues/38)) ([e6dfac9](https://github.com/agenticool/agenticool/commit/e6dfac9348b4bfd831e89b60ff62573f929f5ca1))
* **agents:** sync tracker files, shared AGENTS.md sections, the agent .gitignore block, and browser MCP config ([#42](https://github.com/agenticool/agenticool/issues/42)) ([30fca27](https://github.com/agenticool/agenticool/commit/30fca27023240368b96036e2b6c598ea7a4f5c26))
* **delivery:** pair ready leaves of different phase epics from a plan-wide independence record ([#46](https://github.com/agenticool/agenticool/issues/46)) ([0f93082](https://github.com/agenticool/agenticool/commit/0f9308278d2be637fdc0e7db1b791bdb15388448))
* **repository:** scaffold the monorepo and release pipeline ([#28](https://github.com/agenticool/agenticool/issues/28)) ([db32c1e](https://github.com/agenticool/agenticool/commit/db32c1e551d00122b9a823b3f3a475c1cd2e0cf7))
* **tracker:** install only the tracker package in the reusable tracker workflows ([#54](https://github.com/agenticool/agenticool/issues/54)) ([782a63f](https://github.com/agenticool/agenticool/commit/782a63fdc54747e7041c98426defd8ad0ffa8118))


### Bug Fixes

* **agents:** point the agents skill at consumer paths ([#48](https://github.com/agenticool/agenticool/issues/48)) ([3738a1a](https://github.com/agenticool/agenticool/commit/3738a1a0ae7ce33023feb7de80b54b3152ca03bb))
* **agents:** prefix shared skills and agents with ac- and rename the agents skill to agent-config ([#62](https://github.com/agenticool/agenticool/issues/62)) ([0ea3b35](https://github.com/agenticool/agenticool/commit/0ea3b352bc59fee115cf57a807ffa452329db210))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @agenticool/board bumped from ^0.0.0 to ^0.1.0
    * @agenticool/core bumped from ^0.0.0 to ^0.1.0
