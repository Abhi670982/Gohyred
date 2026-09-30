import requests
from bs4 import BeautifulSoup

def test_extract_details():
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)'
    }
    url = "https://www.freejobalert.com/articles/assam-riffles-technical-and-tradesman-recruitment-rally-notification-2026-3068597"
    resp = requests.get(url, headers=headers)
    soup = BeautifulSoup(resp.text, 'html.parser')
    
    print("Links:")
    for a in soup.find_all('a'):
        text = a.get_text(strip=True).lower()
        href = a.get('href', '')
        if not href or not href.startswith('http') or 'freejobalert.com' in href:
            continue
        if len(text) < 30 and len(text) > 2:
            print(f"[{text}] -> {href}")

if __name__ == '__main__':
    test_extract_details()
