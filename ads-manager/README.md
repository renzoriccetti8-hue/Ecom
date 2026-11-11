# Pocket Ads Manager

A phone-friendly stand-in for the Meta Ads Manager app.

Live page (private to you): https://claude.ai/artifact/MgqvTHu1w3YqBhppwERVVk

## What it does
- Pick any ad account your Meta Ads connection can see.
- Date ranges: Today, Yesterday, 7/14/30 days, This month, Last month, Lifetime.
- Account totals: spend, purchases, cost per purchase, ROAS, purchase value,
  impressions, reach, CPM, CTR, link clicks, CPC, adds to cart, checkouts.
- Daily spend chart (monthly for Lifetime). Tap a bar for that day's numbers.
- Campaigns → Ad sets → Ads, with sort and On / Off / Had spend filters.
- On/off switches with a confirm step. Turning something back on is refused
  if it has unpublished edits staged in Ads Manager, so those never go live by accident.

## How it works
`index.html` is a claude.ai Artifact page. It calls your Meta Ads connector
through the Artifact `mcp` capability, using your own Claude sign-in. No Meta
token is stored in the page or this repo.

To update it, edit `index.html` and republish it to the same artifact URL.

## Not included yet
Budget edits and creating ads. Through this connector, editing a live budget
can auto-pause the campaign, so that is left to the web Ads Manager for now.
