class BaseParser:
    def __init__(self, http_client):
        self.http_client = http_client
        self.allowed_domains = []

    def discover(self):
        """Find listings on the source website."""
        raise NotImplementedError

    def extract_listing(self, item):
        """Extract basic data from the list view."""
        raise NotImplementedError

    def extract_notification(self, item):
        """Extract detailed data from the PDF or detail page."""
        raise NotImplementedError

    def normalize(self, item):
        """Clean and normalize the data into standard format."""
        raise NotImplementedError
