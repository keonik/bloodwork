What an agent needs about Bloodwork and cannot read off the code. Format: [the wiki skill](https://github.com/keonik/skills/blob/main/skills/wiki/SKILL.md). Decisions that meet the ADR bar are in [docs/adr](../docs/adr/).

## Decisions

- [decision-agent-answers.md](decision-agent-answers.md): What a small model gets back, and what is logged for codegen.
- [decision-browser-order.md](decision-browser-order.md): Which browser is found first, and which paths are not searched.
- [decision-daemon-stop.md](decision-daemon-stop.md): A broken signal watcher stops the daemon.
- [decision-env-bundle.md](decision-env-bundle.md): Env lists its services instead of using std.sys.Host.
- [decision-example-suites.md](decision-example-suites.md): Which example files must stay runnable on which engine.

## Problems

- [problem-safari-webdriver.md](problem-safari-webdriver.md): What safaridriver does that the Safari engine works around.

## Playbooks

- [playbook-running-the-benches.md](playbook-running-the-benches.md): How to run the bench scripts, what each needs, and the traps they are written around.
