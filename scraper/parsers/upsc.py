from bs4 import BeautifulSoup
from urllib.parse import urljoin
from core.base_parser import BaseParser

class UPSCParser(BaseParser):
    def __init__(self, http_client):
        super().__init__(http_client)
        self.allowed_domains = ["upsc.gov.in"]
        self.base_url = "https://upsc.gov.in/"
        # UPSC Active Exams page
        self.listing_url = "https://upsc.gov.in/active-examinations"

    def discover(self):
        html = self.http_client.get(self.listing_url)
        if not html:
            return []
            
        soup = BeautifulSoup(html, 'html.parser')
        listings = []
        
        # Searching for examination links
        for tr in soup.find_all('tr'):
            tds = tr.find_all('td')
            if not tds:
                continue
                
            # Usually the first or second column has the exam name and link
            for a_tag in tr.find_all('a', href=True):
                title = a_tag.get_text(strip=True)
                href = a_tag['href']
                
                if len(title) > 5:
                    full_url = urljoin(self.base_url, href)
                    listings.append({
                        "title": title,
                        "url": full_url
                    })
                    
        return listings

    def extract_listing(self, item):
        return item

    def extract_notification(self, item):
        return item

    def normalize(self, item):
        return {
            "organization_name": "Union Public Service Commission",
            "title": item.get("title", "Unknown Title"),
            "official_url": item.get("url"),
            "status": "needs_review",
            "confidence": 0.8
        }
