from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

CountryFilterMode = Literal["include", "exclude"]


class UserBase(BaseModel):
    username: str = Field(min_length=1, max_length=10)

    @field_validator("username", mode="before")
    @classmethod
    def strip_username(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip()
        return v


class UserResponse(UserBase):
    id: int
    room_id: Optional[int] = None

    model_config = ConfigDict(from_attributes=True)


class RoomCreateRequest(UserBase):
    pin: str = Field(min_length=4, max_length=8, pattern=r"^\d{4,8}$")

    @field_validator("pin", mode="before")
    @classmethod
    def strip_pin(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip()
        return v


class RoomJoinRequest(RoomCreateRequest):
    pass


class MovieBase(BaseModel):
    tmdb_id: Optional[int] = None
    title: str
    year: Optional[int] = None
    genres: Optional[List[str]] = None
    countries: Optional[List[str]] = None
    tags: Optional[List[str]] = None
    rating: Optional[float] = None
    poster_url: Optional[str] = None
    description: Optional[str] = None


class MovieResponse(MovieBase):
    id: int

    model_config = ConfigDict(from_attributes=True)


class SwipeCreate(BaseModel):
    movie_id: int
    is_liked: bool


class SwipeResponse(BaseModel):
    id: int
    user_id: int
    movie_id: int
    is_liked: bool
    created_at: datetime
    is_match: bool = False
    movie: Optional[MovieResponse] = None

    model_config = ConfigDict(from_attributes=True)


class MatchResponse(BaseModel):
    movie: MovieResponse
    matched_with: List[str] = []
    matched_at: Optional[datetime] = None


class UserFiltersUpdate(BaseModel):
    max_age: Optional[int] = Field(default=None, ge=1, le=40)
    genres: List[str] = Field(default_factory=list)
    min_rating: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    countries: List[str] = Field(default_factory=list)
    countries_mode: CountryFilterMode = "include"


class FilterValues(BaseModel):
    max_age: Optional[int] = None
    genres: List[str] = Field(default_factory=list)
    min_rating: Optional[float] = None
    countries: List[str] = Field(default_factory=list)
    countries_mode: CountryFilterMode = "include"


class EffectiveFilterValues(BaseModel):
    max_age: int
    genres: List[str] = Field(default_factory=list)
    min_rating: Optional[float] = None
    countries: List[str] = Field(default_factory=list)
    excluded_countries: List[str] = Field(default_factory=list)


class FiltersStateResponse(BaseModel):
    my: FilterValues
    effective: EffectiveFilterValues
    partner_genres: List[str] = Field(default_factory=list)
    partner_countries: List[str] = Field(default_factory=list)
    partner_excluded_countries: List[str] = Field(default_factory=list)
    participants: int = 1


class UndoSwipeResponse(BaseModel):
    movie: MovieResponse
    was_liked: bool


class RoomStateResponse(BaseModel):
    matches: List[MatchResponse]
    filters: FiltersStateResponse
    users: List[UserResponse]
