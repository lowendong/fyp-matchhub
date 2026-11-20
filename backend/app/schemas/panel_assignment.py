from typing import Literal

from pydantic import BaseModel, Field, PositiveInt, model_validator


class PanelAssignmentUpdate(BaseModel):
    panel_one_user_id: int = Field(..., gt=0)
    panel_two_user_id: int = Field(..., gt=0)


class PanelGenerateRequest(BaseModel):
    random_seed: int | None = Field(default=None, ge=1, le=2_147_483_647)
    mode: Literal["missing", "rebalance_unpublished", "rebalance_ready"] = "missing"
    assignment_ids: list[PositiveInt] | None = Field(default=None, min_length=1)


class PanelValidationUpdate(PanelAssignmentUpdate):
    assignment_id: int | None = Field(default=None, gt=0)
    project_allocation_id: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def require_one_target(self):
        if (self.assignment_id is None) == (self.project_allocation_id is None):
            raise ValueError("Provide either an assignment ID or an unassigned project ID.")
        return self


class PanelValidateRequest(BaseModel):
    assignments: list[PanelValidationUpdate] = Field(default_factory=list)


class PanelPublishExpectation(PanelAssignmentUpdate):
    assignment_id: PositiveInt


class PanelPublishRequest(BaseModel):
    assignment_ids: list[PositiveInt] | None = Field(default=None, min_length=1)
    expected_assignments: list[PanelPublishExpectation] | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def require_unique_assignments(self):
        if self.assignment_ids and len(self.assignment_ids) != len(set(self.assignment_ids)):
            raise ValueError("Select each assignment only once.")
        if self.expected_assignments is not None:
            expected_ids = [item.assignment_id for item in self.expected_assignments]
            if (self.assignment_ids is None or len(expected_ids) != len(set(expected_ids))
                    or set(expected_ids) != set(self.assignment_ids)):
                raise ValueError("The publication preview must match the selected assignments.")
        return self


class PanelLecturerSettingUpdate(BaseModel):
    is_available: bool | None = None
    max_panel_load: int | None = Field(default=None, ge=0, le=500)

    @model_validator(mode="after")
    def require_setting_values(self):
        if not self.model_fields_set:
            raise ValueError("Provide availability or panel capacity to update.")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Availability and panel capacity cannot be empty.")
        return self


class PanelConflictCreate(BaseModel):
    project_allocation_id: int = Field(..., gt=0)
    lecturer_user_id: int = Field(..., gt=0)
    reason: str | None = Field(default=None, max_length=500)
