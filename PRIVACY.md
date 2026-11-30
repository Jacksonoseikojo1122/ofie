# Privacy

Ofie is a free, open-source house designer. It is built so that it does not need to know who you are.

## What Ofie does not collect

- No accounts, no sign-up, no names, emails or phone numbers.
- No cookies, no analytics, no advertising or tracking scripts.
- Your house design is not stored on any server. It lives in your browser and in the link you choose to share.

## What is processed, and by whom

| What | Why | Where it goes |
|---|---|---|
| The location you pick (latitude and longitude) | To fetch climate data | Ofie's server rounds it to a grid cell about 11 km across and asks Open-Meteo for that cell's weather history. The cell's climate file may be cached so the next person asking about that area gets it faster. The cache holds weather data only, never who asked. |
| A place name you type in the search box | To find the place | Sent from your browser to the Open-Meteo geocoding service. |
| Map tiles, if you open the map | To show the map | Loaded from OpenStreetMap's tile servers. |
| Your device's location, only if you press "Use my location" | To pick your current place | Read by your browser after you allow it, then treated like any picked location above. Ofie never reads it without that button. |
| Standard request logs (IP address, time, page) | Running the website | Kept by the hosting provider (Vercel) under its own policy, for a short time. Ofie does not read or keep them for any other purpose. |

Third-party policies: [Open-Meteo](https://open-meteo.com/en/terms), [OpenStreetMap tiles](https://osmfoundation.org/wiki/Privacy_Policy), [Vercel](https://vercel.com/legal/privacy-policy).

## Laws

Ofie is run from Ghana and is designed to meet the Ghana Data Protection Act, 2012 (Act 843) and the EU General Data Protection Regulation (GDPR). It collects no personal data of its own, and it is not aimed at children.

## Contact

Questions or requests: open an issue on GitHub, or email jacksonoseikojo@gmail.com.
