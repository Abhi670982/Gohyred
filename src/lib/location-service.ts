const COMMON_LOCATIONS = [
  "Noida, Uttar Pradesh, India",
  "North Delhi, Delhi, India",
  "Delhi, India",
  "Delhi NCR, India",
  "Dehradun, Uttarakhand, India",
  "Bangalore, Karnataka, India",
  "Bengaluru, Karnataka, India",
  "Mumbai, Maharashtra, India",
  "Hyderabad, Telangana, India",
  "Gurugram, Haryana, India",
  "Gurgaon, Haryana, India",
  "Pune, Maharashtra, India",
  "Chennai, Tamil Nadu, India",
  "Kolkata, West Bengal, India",
  "Ahmedabad, Gujarat, India",
  "Jaipur, Rajasthan, India",
  "Chandigarh, India",
  "Uttar Pradesh, India",
  "Uttarakhand, India",
  "Maharashtra, India",
  "Karnataka, India",
  "Tamil Nadu, India",
  "West Bengal, India",
  "Gujarat, India",
  "Rajasthan, India",
  "Haryana, India",
  "Telangana, India",
  "Kerala, India",
  "India",
  "San Francisco, California, United States",
  "New York, New York, United States",
  "London, England, United Kingdom",
  "Singapore"
];

export const fetchLocationSuggestions = async (query: string): Promise<string[]> => {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];

  const localMatches = COMMON_LOCATIONS.filter(loc => loc.toLowerCase().startsWith(q));

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&limit=15`, {
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Gohyred/1.0 (job-fusion)'
      }
    });

    if (!res.ok) return localMatches;

    const data = await res.json();
    const fetchedSuggestions: string[] = [];

    data.forEach((item: any) => {
      const address = item.address || {};
      const addresstype = (item.addresstype || '').toLowerCase();
      const type = (item.type || '').toLowerCase();
      const cls = (item.class || '').toLowerCase();
      const name = (item.name || '').trim();

      const isCityType = ['city', 'town', 'municipality'].includes(addresstype) || 
                         (cls === 'place' && ['city', 'town', 'municipality'].includes(type));
      const isStateType = ['state', 'province', 'region'].includes(addresstype) || 
                          (cls === 'boundary' && type === 'administrative' && address.state && address.state.toLowerCase() === name.toLowerCase());
      const isCountryType = ['country'].includes(addresstype) || 
                            (cls === 'boundary' && type === 'administrative' && address.country && address.country.toLowerCase() === name.toLowerCase());

      let primaryName = '';
      let stateName: string | undefined = undefined;
      let countryName: string | undefined = undefined;

      if (isCityType) {
        primaryName = address.city || address.town || name;
        stateName = address.state;
        countryName = address.country;
      } else if (isStateType) {
        primaryName = address.state || name;
        countryName = address.country;
      } else if (isCountryType) {
        primaryName = address.country || name;
      } else if (addresstype === 'administrative' || type === 'administrative') {
        if (address.city && address.city.toLowerCase() === name.toLowerCase()) {
          primaryName = address.city;
          stateName = address.state;
          countryName = address.country;
        } else if (address.town && address.town.toLowerCase() === name.toLowerCase()) {
          primaryName = address.town;
          stateName = address.state;
          countryName = address.country;
        } else if (address.state && address.state.toLowerCase() === name.toLowerCase()) {
          primaryName = address.state;
          countryName = address.country;
        } else if (address.country && address.country.toLowerCase() === name.toLowerCase()) {
          primaryName = address.country;
        }
      }

      if (primaryName) {
        const parts = [primaryName, stateName, countryName].filter(Boolean);
        const uniqueParts = parts.filter((val, idx, arr) => arr.indexOf(val) === idx);
        const formatted = uniqueParts.join(', ');
        if (formatted.toLowerCase().startsWith(q)) {
          fetchedSuggestions.push(formatted);
        }
      }
    });

    const validFetched = fetchedSuggestions.filter(val => val && val.toLowerCase().startsWith(q));
    return Array.from(new Set([...localMatches, ...validFetched]));
  } catch (error) {
    return localMatches;
  }
};
