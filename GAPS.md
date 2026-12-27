# Gaps this app found

What building Tailboard showed Pluggie cannot do yet, and what the app does instead.

| Gap | What the app does |
|---|---|
| A function answers at most 20 calls a minute per calling address, even with a project token. A Worker calls from one address, so all visitors share those 20. | Every page needs one call and every change two. When the limit is reached, the page says the app is busy and offers to try again. A real launch needs a higher limit for calls with a project token. |
| A function may make 600 changes and queries a minute, shared by all visitors. | Members are read once per call, and sample companies are created in bulk. |
| A free project holds at most 1,000 entries, and the refusal has the code 429, like a rate limit. | A sample company takes about 80 entries, and at most eight exist at once. A new one replaces the oldest, unless all were opened in the last 10 minutes. A launch needs a paid plan. |
| Auth has no way to change or reset a password. | The account page and the sign-in page say so plainly. |
| Auth has no roles or groups that a project can define. | Roles live in the private `members` collection and the function checks them on every call. |
| A project token cannot turn a service on. | The owner turns on Auth in Pluggie. Until then the app says that accounts are not open and offers the demo. |
| A job that runs a function is answered 401 by that function. | The Worker runs the same clean-up every hour. The job stays declared, and running both is harmless. |
| Functions are accepted only as JavaScript. | `npm run apply` bundles the TypeScript first. |
| `config apply` accepts only the `content` section. | `npm run apply` sends functions, templates and jobs through the operations that own them. |
| Delivery writes have no conditional update and no increment. | Stock and job changes read, check and write. Two people changing the same count at the same moment can lose one change. |
| Bulk writes can create and delete, but not update. | Updates go one by one. |
| An entry must be created in its workflow's first state. | The sample company creates its jobs and then moves them. |
| A field can be unique only across the whole collection, not within one company. | The function checks for duplicates inside the company. |
| A delivery query cannot filter by `id`. | The function reads a single entry by its address. |
| Cloudflare replaces the body of a 502 or 504 answer from the platform. | The functions never answer with those codes. |
