from bs4 import BeautifulSoup
from urllib.parse import urljoin
from core.base_parser import BaseParser

class RRBParser(BaseParser):
    def __init__(self, http_client, regional_url):
        super().__init__(http_client)
        self.allowed_domains = ["gov.in", "indianrailways.gov.in"]
        self.base_url = regional_url
        self.listing_url = regional_url

    def discover(self):
        html = self.http_client.get(self.listing_url)
        if not html:
            return []
            
        soup = BeautifulSoup(html, 'html.parser')
        listings = []
        
        # RRB notifications usually include "CEN" (Centralized Employment Notice)
        keywords = ['cen', 'recruitment', 'notice', 'ntpc', 'group d']
        
        for a_tag in soup.find_all('a', href=True):
            title = a_tag.get_text(strip=True).lower()
            href = a_tag['href']
            
            if any(k in title for k in keywords) or 'cen' in href.lower():
                actual_title = a_tag.get_text(strip=True)
                if len(actual_title) > 5:
                    full_url = urljoin(self.base_url, href)
                    listings.append({
                        "title": actual_title,
                        "url": full_url
                    })
                    
        return listings

    def extract_listing(self, item):
        return item

    def extract_notification(self, item):
        return item

    def normalize(self, item):
        return {
            "organization_name": "Railway Recruitment Board (RRB)",
            "title": item.get("title", "Unknown Title"),
            "official_url": item.get("url"),
            "status": "needs_review",
            "confidence": 0.8
        }
