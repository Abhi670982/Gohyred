from bs4 import BeautifulSoup
from urllib.parse import urljoin
from core.base_parser import BaseParser

class StatePSCParser(BaseParser):
    def __init__(self, http_client, organization_name, listing_url, allowed_domains):
        super().__init__(http_client)
        self.organization_name = organization_name
        self.listing_url = listing_url
        self.allowed_domains = allowed_domains
        self.base_url = listing_url # Usually the root or base

    def discover(self):
        html = self.http_client.get(self.listing_url)
        if not html:
            return []
            
        soup = BeautifulSoup(html, 'html.parser')
        listings = []
        
        # Heuristic: search for words like 'Notification', 'Apply', 'Advertisement'
        keywords = ['notification', 'advertisement', 'recruitment', 'apply', 'vacancy']
        
        for a_tag in soup.find_all('a', href=True):
            title = a_tag.get_text(strip=True).lower()
            href = a_tag['href']
            
            # If the link text contains recruitment keywords or the URL points to a PDF
            if any(k in title for k in keywords) or '.pdf' in href.lower():
                actual_title = a_tag.get_text(strip=True)
                if len(actual_title) > 10:
                    full_url = urljoin(self.base_url, href)
                    
                    # Ensure it stays within allowed domains (or is a valid document link)
                    if any(domain in full_url for domain in self.allowed_domains):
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
            "organization_name": self.organization_name,
            "title": item.get("title", "Unknown Title"),
            "official_url": item.get("url"),
            "status": "needs_review",
            "confidence": 0.7 # Lower confidence for generic state parser
        }
