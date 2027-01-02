# Contributing to MCSOA

Thank you for wanting to help! You do not need to be a programmer. Every small thing counts, and if anything here is unclear, just [open an issue](https://github.com/samanbeer/MCSOA/issues) and ask.

## Ways to help

**Without writing code**

- **Try it and report what breaks.** Reports from iPhones and iPads, older phones and less common devices help the most, because there are many devices I cannot test myself.
- **Suggest an idea.** Describe what you wanted to do and what got in your way.
- **Improve the texts.** Fix a typo or explain something better in the README or on the website.
- **Tell a friend or star the project**, so that more people find it.

**With code**

- Look for issues labelled [good first issue](https://github.com/samanbeer/MCSOA/labels/good%20first%20issue) or [help wanted](https://github.com/samanbeer/MCSOA/labels/help%20wanted). If there are none right now, any open issue is fine.
- Small fixes can go straight to a pull request. **For anything bigger, please open an issue first**, so that you do not spend time on something that does not fit or that somebody is already working on.

## Reporting a bug

[Open an issue](https://github.com/samanbeer/MCSOA/issues/new) and include:

1. What you did, what you expected and what happened instead.
2. Your device and system, for example *Xiaomi 12X, Android 14, rooted*.
3. The MCSOA version.
4. The Minecraft version and software (Paper, Fabric, Forge...), if it is about a server.
5. A screenshot or the part of the log with the error.

Please remove passwords, setup codes, IP addresses and player names before posting a log. Issues are public.

### Security problems

Please do not describe a security problem in a public issue. Open an issue that only says you found one, without any details, and we will agree on a private way to share it.

## Running MCSOA on your computer

You need [Git](https://git-scm.com/) and [Node.js 22](https://nodejs.org/). Fork the repository on GitHub, then:

```bash
git clone https://github.com/YOUR-NAME/MCSOA.git
cd MCSOA
```

Start the backend in one terminal:

```bash
cd backend
npm ci
npm run dev
```

Start the web interface in a second one:

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. Changes show up right after you save a file.

- Your test servers are stored in the `data` folder of the project, which Git ignores.
- If MCSOA is already running on the same computer, quit it first. Both use port 3000.
- Set the environment variable `MCSOA_TELEMETRY=0` to keep your development copy out of the usage statistics.

## Where things are

| Folder | What is inside |
| --- | --- |
| `backend/` | The heart of MCSOA: runs the servers and provides the API (TypeScript, Hono) |
| `frontend/` | The web interface, which all the apps show too (React, Vite) |
| `android/` | Android app (Kotlin) |
| `ios/` | iPhone and iPad app (Swift) |
| `desktop/` | Windows and macOS app (Go, Wails) |
| `relay/` | The server behind the public `*.mcsoa.party` addresses (Node.js) |
| `docs/` | The website [mcsoa.party](https://www.mcsoa.party/) |
| `install.sh` | Installer for Linux, Raspberry Pi and Termux |

Most features only need `backend/` and `frontend/`. A change there reaches every platform at once.

## Checking your change

Run the checks for the parts you changed:

| Changed | Run |
| --- | --- |
| `backend/` or `relay/` | `npm ci` in `relay`, then `npm ci`, `npm run build` and `npm test` in `backend` |
| `frontend/` | `npm run build` in `frontend`, and look at the page at phone width as well |
| `android/` | `gradle :app:compileReleaseKotlin` in `android` (JDK 17, Android SDK, Gradle 8.11) |
| `desktop/` | `go mod tidy` and `go vet ./...` in `desktop` (Go 1.23) |

You do not have to be able to run all of them. GitHub runs the tests on your pull request too, except for the iOS app. If you could not test something, just say so.

## A few things to keep in mind

- **Phones come first.** Android is the main platform, often on an old phone. Keep it light on memory, processor and battery.
- **Worlds are precious.** Nothing may delete or overwrite someone's world without asking.
- **Keep it simple.** Buttons and messages should make sense to somebody who has never run a server. The interface is in English.
- **The backend runs on Bun, Node.js 22 and Node.js 18** (iOS), so avoid features that only one of them has.
- **New API routes are for admins only** until they are added to `backend/src/permissions.ts`.
- **Add a test** in `backend/test/` when you fix a bug or add behaviour to the backend.
- **Please ask before adding a dependency.** Each one makes the apps bigger.
- **Do not use Minecraft's own textures, sounds or logos.** Draw your own.

## Sending a pull request

1. Create a branch in your fork: `git switch -c fix-short-description`.
2. Keep one pull request to one topic. It is easier to check and gets merged sooner.
3. Name commits the way the project does, for example `fix(android): keep the server running after the screen turns off` or `feat: add a dark theme`.
4. Open the pull request against `main`. Write what it changes and why, how you tested it, and add a screenshot if it changes how something looks.

You do not need to change version numbers or release anything. After a merge, I take care of that.

MCSOA is a hobby project, so an answer can take a while. It is fine to send a friendly reminder.

## License

MCSOA is licensed under the [GNU GPL v3.0](LICENSE). By contributing, you agree that your contribution is released under the same license. Only send code that you wrote or that has a compatible license, and say where it comes from.
