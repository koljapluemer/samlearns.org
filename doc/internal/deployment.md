# Deployment

The site is served at `https://www.samlearns.org` by Netlify (project `samlearns`, free plan); `samlearns.org` redirects there. To publish the current checkout:

```sh
mise run deploy              # refuses uncommitted changes
bash deploy/deploy.sh        # a draft on its own address, to try first
```

The build runs here, not on Netlify, with `THEADOC_PUBLIC_ORIGIN=https://www.samlearns.org`, so copied views can still fetch their dataset packs. Only changed files are uploaded. [netlify.toml](../../netlify.toml) sets the headers [datasets.md](../datasets.md) asks for and redirects addresses of the earlier sam-learns app, which is offline, to their counterpart or the homepage.

Every page counts its view with GoatCounter (`koljasam.goatcounter.com`, the script is in the page head in `scripts/build/pages.mjs`): pseudonymous page views, no cookies, nothing about what a learner does. The site says so in its footer and in each view's menu (`site.privacy`).

To roll back, publish an earlier deploy in Netlify under Deploys.

The free plan allows 100 GB of traffic a month for all projects of the account together. Beyond that the sites pause; nothing is charged as long as the account has no payment method.

DNS is at Namecheap: `www` is a CNAME to `samlearns.netlify.app`, the apex an A record to Netlify. Email forwarding also depends on Namecheap's nameservers.
