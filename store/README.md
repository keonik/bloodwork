# Putting the extension in the Chrome Web Store

What only the owner can do, in order. Google's pages were read on 30 December 2026.

## 1. Account

- [ ] Choose the Google account. Its email address [cannot be changed later](https://developer.chrome.com/docs/webstore/register), and Google suggests one used only for this.
- [ ] Turn on [2-Step Verification](https://developer.chrome.com/docs/webstore/program-policies/two-step-verification); it is required before publishing.
- [ ] [Register](https://developer.chrome.com/docs/webstore/register) and pay the one-time fee ([5 US dollars in 2020](https://blog.chromium.org/2020/03/new-developer-dashboard-and.html); trust the sign-up screen).
- [ ] On the **Account** page set the publisher name, shown as "Offered by": **[BLANK: PUBLISHER NAME]**
- [ ] Add and verify the contact email, which is [shown on the listing](https://developer.chrome.com/docs/webstore/set-up-account): **[BLANK: CONTACT EMAIL]**
- [ ] Declare trader or non-trader: **[BLANK: TRADER OR NON-TRADER]**. This is yours to decide. [Google's page](https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure) defines them as:
  > **Trader:** Any natural person or any legal person, who is acting for purposes relating to his trade, business, craft or profession in relation to contracts on this marketplace.
  >
  > **Non-trader:** Any natural person or any legal person, who is acting for purposes which are outside of his trade, business, craft or profession in relation to contracts on this marketplace.

  It adds that "it is the developer's responsibility to accurately self-declare their trader/non-trader status". A trader's verified details are shown to users: [Google named](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/ZI9R_KAA3BQ) phone number, postal address and contact email in 2024.

## 2. Draft upload, for the id

- [ ] Approve the icon (`extension/icon-128.png`) and the promo tile (`store/icon/tile-440x280.png`), or ask for changes.
- [ ] `node store/pack.mjs` writes `build/bloodwork-bridge-VERSION.zip`. The same commit always gives the same file.
- [ ] In the [dashboard](https://chrome.google.com/webstore/devconsole) press **Add new item** and upload it. **Do not submit it.**
- [ ] Copy the 32-letter item id: **[BLANK: ITEM ID]**

The zip leaves out the manifest's `key`: the store [gives the item its own id](https://developer.chrome.com/docs/extensions/reference/manifest/key), and developers report that [a first upload with a key is refused](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/Su50pbNzRms). The unpacked copy keeps its key and its id.

## 3. Let `bwork` accept it

- [ ] Put the id in `STORE_ID` in `src/bridge.blood`, raise the version in `src/name.blood`, `package.blood` and `extension/manifest.json`, run `node bench/build-id.mjs`, and merge. The store wants a higher version for each new upload. A `bwork` released with `STORE_ID` empty, as 0.1.0 is, turns the store copy away.

## 4. Release `bwork`

- [ ] Push the tag of the version from step 3, then check and publish the draft release it makes. The extension does nothing without `bwork`, and a reviewer has to be able to install it.
- [ ] Follow [reviewer-notes.md](reviewer-notes.md) with the released `bwork`, in Google Chrome.
- [ ] Record those steps as a short video and put the link in the notes: **[BLANK: VIDEO LINK]**

## 5. Submit

- [ ] Pack again and upload the new zip under **Package**.
- [ ] **Store listing:** [listing.md](listing.md) and the pictures.
- [ ] **Privacy:** [privacy-tab.md](privacy-tab.md). The policy it links to is [privacy.md](privacy.md).
- [ ] **Distribution:** free, all regions, visibility **Unlisted** for the first release. [Unlisted](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution) goes through the same review; people need the link to find it.
- [ ] **Test instructions:** [reviewer-notes.md](reviewer-notes.md).
- [ ] **Submit for review.** Clear the box that publishes it automatically if you want to choose the day; an approved item [waits 30 days](https://developer.chrome.com/docs/webstore/publish).

Google says [most reviews take a few days, some a few weeks](https://developer.chrome.com/docs/webstore/review-process), and that new developers, new extensions and powerful permissions get a closer look. This item is all three. A refusal comes by email and names the policy; fix it and submit again, or [appeal once](https://developer.chrome.com/docs/webstore/program-policies/policies).

## Later versions

**To make it public:** on the **Distribution** tab change **Visibility** to **Public** and submit the item again.

Publish the extension first, let Chrome roll it out, then release `bwork`: a newer extension still serves an older `bwork`, but not the reverse. The [decision records](../docs/adr) say why.
