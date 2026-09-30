from pydantic import BaseModel, Field, HttpUrl, field_validator, model_validator
from typing import Optional
from datetime import date

class JobPostingSchema(BaseModel):
    title: str = Field(..., min_length=5, description="Job title")
    organization_name: str = Field(..., min_length=2, description="Hiring organization")
    official_url: HttpUrl = Field(..., description="Official notification URL")
    
    total_vacancies: Optional[int] = Field(None, ge=1, description="Must be positive if provided")
    
    application_start: Optional[date] = None
    application_end: Optional[date] = None
    
    @model_validator(mode='after')
    def check_dates(self) -> 'JobPostingSchema':
        if self.application_start and self.application_end:
            if self.application_end < self.application_start:
                raise ValueError('Application end date must be after or equal to start date')
        return self

def validate_job_payload(payload: dict, allowed_domains: list) -> dict:
    """
    Validates a job dictionary. 
    Returns {"is_valid": bool, "data": dict, "error": str}
    """
    # 1. Domain validation
    url_str = str(payload.get("official_url", ""))
    if not any(domain in url_str for domain in allowed_domains):
        return {
            "is_valid": False,
            "data": payload,
            "error": "URL domain is not in the allowed list"
        }
        
    # 2. Schema validation
    try:
        JobPostingSchema(**payload)
        return {
            "is_valid": True,
            "data": payload,
            "error": None
        }
    except Exception as e:
        return {
            "is_valid": False,
            "data": payload,
            "error": str(e)
        }
