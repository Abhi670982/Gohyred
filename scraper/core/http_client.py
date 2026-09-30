import requests
import time
import logging

class ResilientHTTPClient:
    def __init__(self, delay=3, max_retries=3):
        self.delay = delay
        self.max_retries = max_retries
        self.session = requests.Session()
        self.session.headers.update({
            "User-Agent": "GohyredGovBot/1.0 (+https://gohyred.com)"
        })
        self.logger = logging.getLogger(__name__)

    def get(self, url):
        for attempt in range(self.max_retries):
            try:
                time.sleep(self.delay)
                response = self.session.get(url, timeout=15)
                response.raise_for_status()
                return response.text
            except Exception as e:
                self.logger.warning(f"Failed to fetch {url} on attempt {attempt+1}: {e}")
                time.sleep(self.delay * (attempt + 1))
        self.logger.error(f"Failed to fetch {url} after {self.max_retries} attempts.")
        return None
