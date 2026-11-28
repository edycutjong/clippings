# Security Policy

## Supported Versions
| Version | Supported |
|---|---|
| latest (`main`) | ✅ |

## Reporting a Vulnerability
Please **do not** open a public issue for security vulnerabilities. Instead,
report them privately:

- Email **edy.cu@live.com**, or
- Use GitHub's [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) (Security → Report a vulnerability).

You'll get an acknowledgment within 48 hours and a resolution timeline after
triage. Please give us a reasonable window to patch before public disclosure.

## What counts here
Clippings turns a subreddit's own words into tiles, so content safety is treated as security:
a blocked or moderator-listed word reaching a tile, a harm combination getting filed, or a way
to file or vote more than the rules allow. Each of these has tests (see "Attacks defeated" in the README);
the blocklist property is checked by fast-check on every CI run.
