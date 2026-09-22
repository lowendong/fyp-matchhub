from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChatbotQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=2000)

    @field_validator("question")
    @classmethod
    def strip_question(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Please enter a question.")
        return value


class ChatbotSource(BaseModel):
    label: str
    path: str


class ChatbotTurnOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    question: str
    answer: str
    sources: list[ChatbotSource]
    model: str
    created_at: datetime
