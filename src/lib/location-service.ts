export const fetchLocationSuggestions = async (query: string): Promise<string[]> => {
  if (!query || query.trim().length < 2) return [];
  
  try {
    // Adding a small delay just to be safe with nominatim rate limits
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&limit=5`, {
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Gohyred/1.0 (job-fusion)'
      }
    });
    
    if (!res.ok) return [];
    
    const data = await res.json();
    const suggestions = data.map((item: any) => {
      const addr = item.address || {};
      const city = addr.city || addr.town || addr.village || addr.county || item.name;
      const state = addr.state;
      const country = addr.country;
      
      const parts = [city, state, country].filter(Boolean);
      // Remove consecutive or identical duplicates
      const uniqueParts = parts.filter((val, idx, arr) => arr.indexOf(val) === idx);
      
      return uniqueParts.join(', ');
    });
    
    // Remove duplicates from the array
    return suggestions.filter((val: string, idx: number, arr: string[]) => val && arr.indexOf(val) === idx);
  } catch (error) {
    console.error("Location fetch error:", error);
    return [];
  }
};
