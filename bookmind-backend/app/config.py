from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "production"
    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:3000"

    database_url: str
    redis_url: str

    ai_provider: str = "gemini"
    gemini_api_key: str = ""
    ollama_base_url: str = "http://localhost:11434"
    embedding_model: str = "gemini-embedding-001"
    llm_model: str = "gemini-2.5-flash"

    enable_voice_mode: bool = True
    whisper_model_size: str = "small"
    default_tts_voice: str = "hi-IN-SwaraNeural"

    upload_dir: str = "/var/uploads/bookmind"
    max_upload_mb: int = 100
    chunk_size: int = 1000
    chunk_overlap: int = 200

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
