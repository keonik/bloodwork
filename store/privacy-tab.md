# Privacy tab

Paste into the **Privacy** tab. Field names may differ a little in the dashboard.

## Single purpose

```text
Let an agent on the user's own computer read and operate web pages in this browser, only on the sites the user lists, through the local program bwork.
```

## Permission reasons

**debugger**

```text
Every tool uses it. Input.dispatchMouseEvent, Input.dispatchKeyEvent and Input.insertText give the page real input, which content scripts cannot. Accessibility.getFullAXTree and Page.captureScreenshot read the page. The Fetch domain holds each page load in the agent's tabs so that a move to a site off the user's list is stopped before the request leaves. It is attached only to the agent's own tabs, or to the user's tabs on listed sites after they confirm that in the popup. The agent cannot send DevTools commands: it has a fixed set of tools.
```

**nativeMessaging**

```text
Connects to bwork (host dev.bwork.bridge), the local program the agent calls. It is the only thing the extension talks to. The connection opens only after the user has agreed and switched the bridge on in the popup.
```

**tabGroups**

```text
Puts the agent's tabs in a red group named "bwork", so the user can see which tabs are the agent's. Dragging a tab out of the group takes it back from the agent.
```

**storage**

```text
Keeps the user's settings (the switch, the agreement, the site list, whether their own tabs are open to the agent, the upload folder), the last five files sent, and which open tabs are the agent's.
```

**declarativeNetRequestWithHostAccess**

```text
Adds one response header (Content-Security-Policy: sandbox, without allow-popups) to pages in the agent's own tabs, so they cannot open new windows, which would start outside the site list. One session rule, limited to those tab ids. It blocks, redirects and reads nothing.
```

**Host permission: all sites**

```text
The user decides at run time which sites the agent may use, so they cannot be named in advance. Chrome needs host access both to add the header above and to tell the extension a tab's address, which it checks against the user's list before every action. Asking per site would show a second prompt for each entry in the popup's list without narrowing access, because the debugger permission already covers every site. The extension's own list is what limits it, and it starts empty.
```

## Remote code

**No, I am not using remote code.**

```text
All code is in the package. Scripts evaluated in a page through the debugger are written in the package's own files; what arrives from bwork is the name of one of a fixed set of tools and its arguments (a tab, a target, text, an address), which are passed as data. There is no tool that takes a script.
```

## Data usage

Google counts data handled only on the user's computer. Pages on listed sites can hold any of these, so tick:

- Personally identifiable information
- Health information
- Financial and payment information
- Authentication information
- Personal communications
- Web history (addresses and titles of tabs on listed sites)
- Website content

Do not tick **Location** or **User activity**: it asks for no location and does not record the user's clicks or keys.

Tick all three certifications: not sold, not used for anything unrelated to the single purpose, not used for creditworthiness or lending.

**Privacy policy URL:** `https://github.com/keonik/bloodwork/blob/main/store/privacy.md`
