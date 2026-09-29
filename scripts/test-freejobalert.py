import requests
from bs4 import BeautifulSoup

def test_extract_jobs():
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)'
    }
    url = "https://www.freejobalert.com/"
    resp = requests.get(url, headers=headers)
    soup = BeautifulSoup(resp.text, 'html.parser')
    
    categories = ['Job Notifications', 'State Job Notifications']
    jobs = []
    seen_hashes = set()

    # In freejobalert, headings might be in div with classes nutitle or something similar
    for heading in soup.find_all(['h1', 'h2', 'h3', 'div', 'span', 'strong', 'p']):
        text = heading.get_text(strip=True)
        if text in categories:
            print(f"Found category: {text}")
            # Try to find the container holding the links
            container = heading.find_parent('div', class_='gb-inside-container') or heading.find_parent('div')
            if not container: continue
            
            # For freejobalert, often it uses ul -> li -> a
            ul = container.find_next_sibling('ul') or container.find('ul')
            
            # If not found directly, search parent or next siblings
            if not ul:
                wrapper = heading.find_parent('div', class_='gb-grid-column')
                if wrapper:
                    ul = wrapper.find('ul')
                    
            if not ul:
                # Fallback to all a tags in container
                a_tags = container.find_all('a')
            else:
                a_tags = ul.find_all('a')
                
            for a_tag in a_tags:
                title = a_tag.text.strip()
                if not title or title in categories or 'View More' in title:
                    continue
                link = a_tag.get('href', '')
                if link and not link.startswith('http'): link = f"https://www.freejobalert.com/{link.lstrip('/')}"
                if not link: continue
                
                print(f"Found Job: {title} - {link}")
                
if __name__ == '__main__':
    test_extract_jobs()
