import requests
from bs4 import BeautifulSoup
import json

url = "https://www.freejobalert.com/hcl-recruitment/1109153/"
headers = {'User-Agent': 'Mozilla/5.0'}
resp = requests.get(url, headers=headers)
soup = BeautifulSoup(resp.text, 'html.parser')

def extract_table(heading_keyword):
    table_data = []
    for heading in soup.find_all(['h2', 'span', 'td', 'strong', 'p']):
        if heading_keyword in heading.get_text(strip=True).lower():
            print("Found heading:", heading.get_text(strip=True))
            tr = heading.find_parent('tr')
            if tr:
                next_tr = tr.find_next_sibling('tr')
                count = 0
                while next_tr and count < 10:
                    row_text = next_tr.get_text(" | ", strip=True).lower()
                    if ('important links' in row_text or 'buy' in row_text or 'how to' in row_text):
                        break
                        
                    direct_cells = next_tr.find_all(['td', 'th'], recursive=False)
                    cols = [td.get_text(" ", strip=True) for td in direct_cells]
                    table_data.append(cols)
                    next_tr = next_tr.find_next_sibling('tr')
                    count += 1
            break
    return table_data

print("Vacancy Details Table:")
print(json.dumps(extract_table('vacancy details'), indent=2))
