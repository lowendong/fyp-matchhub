"""Additive review tables; existing proposal schemas do not need alteration."""
from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Text, func

from app.db import Base


class TopicReviewGuard(Base):
    __tablename__ = "topic_review_guard"
    id = Column(Integer, primary_key=True)
    revision = Column(Integer, nullable=False, default=0)


class TopicEmbedding(Base):
    __tablename__ = "topic_embeddings"
    topic_key = Column(String(64), primary_key=True)
    content_hash = Column(String(64), primary_key=True)
    model_version = Column(String(180), primary_key=True)
    embedding_json = Column(Text, nullable=False)
    created_at = Column(DateTime, server_default=func.now())


class TopicProposalVersion(Base):
    __tablename__ = "topic_proposal_versions"
    topic_key = Column(String(64), primary_key=True)
    content_hash = Column(String(64), primary_key=True)
    title = Column(Text, nullable=False)
    description = Column(Text, nullable=False)
    expected_outcome = Column(Text, nullable=False)
    recorded_at = Column(DateTime, server_default=func.now())


class TopicPairReview(Base):
    __tablename__ = "topic_pair_reviews"
    id = Column(Integer, primary_key=True)
    left_key = Column(String(64), nullable=False, index=True)
    right_key = Column(String(64), nullable=False, index=True)
    left_hash = Column(String(64), nullable=False)
    right_hash = Column(String(64), nullable=False)
    decision = Column(String(32), nullable=False)
    reason = Column(Text, nullable=False)
    score = Column(Float, nullable=False)
    threshold = Column(Float, nullable=False)
    model_version = Column(String(180), nullable=False)
    reviewer_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    reviewed_at = Column(DateTime, server_default=func.now())


class TopicClearance(Base):
    __tablename__ = "topic_clearances"
    id = Column(Integer, primary_key=True)
    topic_key = Column(String(64), nullable=False, index=True)
    content_hash = Column(String(64), nullable=False)
    decision = Column(String(32), nullable=False)
    reason = Column(Text, nullable=False)
    reviewer_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    reviewed_at = Column(DateTime, server_default=func.now())
