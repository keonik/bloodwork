# Notes for the reviewer

Paste into the **Test instructions** tab. Fill in the video link first.

```text
The extension works with bwork, a local open-source program. Without bwork it shows its popup and does nothing else.

VIDEO, for a computer that is not an Apple silicon Mac: [BLANK: LINK TO A SHORT VIDEO OF THE STEPS BELOW]

WITHOUT BWORK, on any computer
1. Click the toolbar icon. The popup says OFF, says where page content goes, and offers "Agree and switch on".
2. Type example.com under "Sites it may open" and press Add. It says what the entry covers.
3. Press "Agree and switch on". The popup says bwork is not reachable, because it is not installed. This is expected. Press "Switch off".

WITH BWORK, on an Apple silicon Mac. No account or payment is needed.
1. In Terminal, install it. It writes only to your home folder and needs no password:
   curl -fsSL https://github.com/keonik/bloodwork/releases/latest/download/install.sh | sh -s -- --no-register
2. In the popup add example.com and press "Agree and switch on". It says "ON", then "Connected".
3. In Terminal, set a short name for the program:
   B=~/.local/share/bwork/current/bwork
4. Open a page:
   $B bridge tab_open url=https://example.com
   A new window opens with the tab in a red group named bwork. The page has a red border, and Chrome shows its debugging bar. The answer starts with "tab" and the tab's number. Use that number for N below.
5. Read it:
   $B bridge tab_read tab=N
6. Click its only link, which leads to another site:
   $B bridge tab_click tab=N target=a
   The answer says that the site is not on the allow list, and the page stays where it is.
7. Press "Switch off" in the popup and repeat step 5. It is refused. The tab stays open, leaves the red group and is yours: switching on again does not give it back to the program.
8. To remove bwork: $B uninstall

WHERE TO LOOK IN THE CODE (not minified)
- background.js: TOOLS is the whole list of what the agent can ask for. allowed() is the site list check. settings() treats the bridge as off until the user has agreed.
- guard.js: stops the agent's tabs from moving to a site off the list.
- upload.js: gives a page a file from the folder the user picked.
- look.js: the script that turns a page into short lines. All page scripts are in the package; bwork sends tool names and arguments, never code.
Source: https://github.com/keonik/bloodwork
```
