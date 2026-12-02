# GIF search selection

Candidate services for letting members search for GIFs in Community and chats. Members can already upload, paste or drop in their own ([`feature-community.md`](feature-community.md#posts)).

Status: on hold, by Lauren's decision on 2026-12-01. GIF search is to be added only if it's free, and only after Lauren has seen what it involves and agrees. No service is confirmed free. KLIPY is the one to ask first, with the [questions below](#questions-for-klipy), which haven't been sent. Checked on 2026-12-01, against the services' own pages unless marked otherwise. Check again before choosing.

## Candidates

| | KLIPY | GIPHY |
|---|---|---|
| Price | Not on the pages read. A team member reportedly said on Product Hunt that it's usually free for small projects *(seen only in a search summary)* | Not published. GIPHY emails apps that qualify for full access "to discuss pricing". Its help page says there's a fee *(seen only in a search summary; the page couldn't be opened)* |
| Before full access | 100 calls an hour with a test key | 100 calls an hour with a beta key. Whether a live site may use one isn't stated |
| Full access | Unlimited, requested with a form. What it takes to be approved isn't stated | Requested with an application |
| Credit | Required where it can be seen | "Powered By GIPHY" required |
| Ads | Optional | Not stated on the page read |
| Storing GIFs | Not allowed, except search result thumbnails in a user's copy of the app | Not allowed |
| Searching through our server | Not stated | Not allowed: searches and GIFs must go straight between members' browsers and GIPHY |
| Filtering | Content filters and blocked words, set in its Partner Panel | A `rating` setting. Without it, results can have any rating |

Sources: KLIPY's [developer page](https://klipy.com/developers), [API terms](https://klipy.com/support/api-terms), [general terms](https://klipy.com/support/terms-services) and [privacy policy](https://klipy.com/support/privacy-policy); GIPHY's [API docs](https://developers.giphy.com/docs/api) and [fee help page](https://support.giphy.com/hc/en-us/articles/10389869671322-Is-there-a-fee-for-using-GIPHY-s-API). KLIPY's attribution, search and content filtering docs showed only their menus, so read those in a browser before choosing it.

Tenor, Google's GIF service, [closed its API](https://9to5google.com/2026/06/30/google-tenor-api-gif-updates/) on 2026-06-30.

## What to weigh

- **Privacy in chats.** Chat pictures are stored privately and shown only to people who can see the message. Neither service allows its GIFs to be stored that way, so they would probably load from the service, which could then see the IP address of anyone viewing one, even in a private chat. If GIF search is added, start with Community only.
- **What's collected.** KLIPY's privacy policy lists IP addresses and search terms. Whether searching through our server would keep members' IP addresses out of searches isn't known. It wouldn't hide them when the GIFs themselves load from the service. The Privacy Policy would need to name the service.
- **Ticket sales.** KLIPY's general terms allow only "personal and non-commercial" use, without saying whether that covers apps that use its API. Limicon sells tickets.
- **It can stop.** KLIPY can end access or change the API at any time, without notice. Plan for what members would see where a GIF no longer loads.
- **Age.** KLIPY's general terms set a minimum age of 13, or 16 in the EEA. Its privacy policy asks for a parent or guardian's involvement for anyone under 18. Whether either covers members using our site isn't stated.
- **In the code.** API keys kept on the server are Worker secrets ([`strategy-security.md`](strategy-security.md)). The content security policy (`app/lib/security-headers.ts`) already allows images from any `https:` address, but a search sent straight from the browser would need a `connect-src` entry.

## Questions for KLIPY

A draft to send to developers@klipy.com *(address from a search summary; check it on klipy.com first)*:

> **Subject:** Questions about using the KLIPY API for a small community site
>
> Hello,
>
> We run Limicon, an online event with a private website for its members, expected to be under 1,000 people. We're thinking of adding GIF search to our members' community page, and possibly later to their private chats. We don't show ads. We do sell tickets to the event. Before we apply, could you please answer these questions?
>
> 1. **Cost:** Would production access be free for us? Are there any usage limits or conditions? Could it start to cost money later, and if so, how much notice would we get?
> 2. **Ticket sales:** Your general terms mention "personal and non-commercial" use. Does that apply to sites that use the API? If so, could we use it even though we sell tickets?
> 3. **Searches:** Can our server send searches to KLIPY, so that members' browsers don't contact you when they search? If so, would you receive any information about individual members?
> 4. **Showing GIFs:** Do GIFs have to load from your servers? If so, what do you record about people who view them, such as their IP addresses? Can we send GIFs through our own server without storing them?
> 5. **Member information:** Do we have to send a customer ID or anything else about each member? What do you collect, how do you use it, how long do you keep it, and do you share it?
> 6. **Saved posts:** Can our site save a GIF's address or ID in a post or message so it still appears later? What happens to those GIFs if our access ends or a GIF is removed?
> 7. **Ads:** Can we keep ads turned off completely and permanently?
> 8. **Content:** What's the strictest content filter, and can we make sure it always applies? How do we report a GIF that gets through?
> 9. **Credit:** Where does the KLIPY credit need to appear: in the search box, on each GIF, or both?
> 10. **Age:** Do your age rules apply to our members when they use KLIPY through our site?
>
> Please also send us links to the terms that would apply to us.
>
> Thank you,
> The Limicon Organizing Team
