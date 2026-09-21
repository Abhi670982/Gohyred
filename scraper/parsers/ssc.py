from bs4 import BeautifulSoup
from urllib.parse import urljoin
from core.base_parser import BaseParser

class SSCParser(BaseParser):
    def __init__(self, http_client):
        super().__init__(http_client)
        self.allowed_domains = ["ssc.gov.in", "ssc.nic.in"]
        self.base_url = "https://ssc.gov.in/"
        # We can target the notices page or main page
        self.listing_url = "https://ssc.gov.in/"

    def discover(self):
        html = self.http_client.get(self.listing_url)
        if not html:
            return []
            
        soup = BeautifulSoup(html, 'html.parser')
        listings = []
        
        # This is a generic robust extractor for links that look like notices
        # In a production scenario, you would target specific classes like 'notice-list'
        for a_tag in soup.find_all('a', href=True):
            title = a_tag.get_text(strip=True)
            href = a_tag['href']
            
            # Simple heuristic: if it looks like a PDF notice or has 'notice' in URL
            if '.pdf' in href.lower() or 'notice' in href.lower():
                if len(title) > 10: # Avoid tiny generic links
                    full_url = urljoin(self.base_url, href)
                    listings.append({
                        "title": title,
                        "url": full_url
                    })
                    
        return listings

    def extract_listing(self, item):
        # For SSC, basic data is usually just the title and link
        return item

    def extract_notification(self, item):
        # We would download the PDF or detail page here
        # For Phase 1 (deterministic, no AI), we just return what we have
        # so it can go to 'needs_review' queue
        return item

    def normalize(self, item):
        # Convert to DB schema format
        return {
            "organization_name": "Staff Selection Commission",
            "title": item.get("title", "Unknown Title"),
            "official_url": item.get("url"),
            "status": "needs_review",
            "confidence": 0.8
        }
