import requests
from bs4 import BeautifulSoup
import json

resp = requests.get("https://www.freejobalert.com/articles/tmb-recruitment-2026-apply-online-for-senior-relationship-manager-relationship-manager-posts-3069007", headers={'User-Agent': 'Mozilla/5.0'})
soup = BeautifulSoup(resp.text, 'html.parser')

important_links = []
date_items = []
apply_url = None
notification_url = None

# 1. Extract ALL valid links
for a in soup.find_all('a'):
    href = a.get('href', '')
    text = a.get_text(" ", strip=True)
    if not href or href.startswith('#'): continue
    
    # Filter junk
    lower_href = href.lower()
    if 'freejobalert.com' in lower_href or 'whatsapp.com' in lower_href or 'telegram.org' in lower_href or 't.me' in lower_href or 'instagram.com' in lower_href or 'play.google.com' in lower_href or 'youtube.com' in lower_href or 'facebook.com' in lower_href or 'twitter.com' in lower_href or 'news.google.com' in lower_href or 'profile.google.com' in lower_href or 'arattai.in' in lower_href:
        continue
    
    if not text: continue
    
    # Add to important links
    important_links.append({'label': text, 'url': href})
    
    # Also assign to apply_url/notification_url if it matches perfectly
    tlow = text.lower()
    if ('apply' in tlow or 'registration' in tlow or 'click here' in tlow) and not apply_url:
        apply_url = href
    elif ('notification' in tlow or '.pdf' in lower_href) and not notification_url:
        notification_url = href

# 2. Extract Dates from anywhere
# Some dates are in lists under "Important Date"
for heading in soup.find_all(['h2', 'h3', 'div', 'b', 'strong', 'span', 'td', 'p']):
    text = heading.get_text(strip=True).lower()
    if len(text) < 40 and 'important date' in text:
        parent = heading.find_parent(['td', 'div'])
        if parent and parent.find('ul'):
            for li in parent.find('ul').find_all('li'):
                date_items.append(li.get_text(" ", strip=True))

# 3. Extract dates from Tables that have "Date" in headers
for tbl in soup.find_all('table'):
    # Check headers
    headers = [th.get_text(strip=True).lower() for th in tbl.find_all(['th', 'td'])]
    has_date_col = any('date' in h for h in headers)
    if has_date_col:
        for tr in tbl.find_all('tr'):
            cells = tr.find_all(['td', 'th'])
            row_text = " : ".join([c.get_text(" ", strip=True) for c in cells])
            if any(char.isdigit() for char in row_text) and 'date' not in row_text.lower():
                # wait, if it's "23 September 2026", it might not have 'date' in the row itself if headers had it!
                # Let's just prefix it with the headers!
                if len(cells) == len(tbl.find('tr').find_all(['th', 'td'])):
                    # Match cell to header
                    header_cells = tbl.find('tr').find_all(['th', 'td'])
                    for i, cell in enumerate(cells):
                        if i < len(header_cells) and cell.name == 'td':
                            val = cell.get_text(" ", strip=True)
                            if any(char.isdigit() for char in val):
                                h_text = header_cells[i].get_text(" ", strip=True)
                                if 'date' in h_text.lower():
                                    date_items.append(f"{h_text} : {val}")

# deduplicate
date_items = list(dict.fromkeys(date_items))
important_links = [dict(t) for t in {tuple(d.items()) for d in important_links}]

print("Important Links:", json.dumps(important_links, indent=2))
print("Dates:", json.dumps(date_items, indent=2))
print("Apply URL:", apply_url)
print("Notification URL:", notification_url)

