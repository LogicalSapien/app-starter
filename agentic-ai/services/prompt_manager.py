"""
Prompt Management Service — provider chain with database-first, local-file fallback.

Supports versioning, A/B weighted selection, and usage tracking.
"""

from __future__ import annotations

import logging
import os
import re
from abc import ABC, abstractmethod
from typing import Any

logger = logging.getLogger(__name__)


# ── Abstract Provider ──────────────────────────────────────────────────────

class PromptProvider(ABC):
    """Abstract base class for prompt providers."""

    @abstractmethod
    def initialize(self) -> None:
        """Initialize the provider."""

    @abstractmethod
    def get_prompt(self, name: str) -> Any:
        """Get a prompt by name."""

    @abstractmethod
    def compile_prompt(self, prompt: Any, variables: dict[str, Any]) -> str:
        """Compile a prompt with variables."""


# ── Local File Provider ────────────────────────────────────────────────────

class LocalFilePromptProvider(PromptProvider):
    """File-based prompt provider: prompts/local/{agent}/{prompt_type}.md"""

    def __init__(self, prompts_dir: str = "prompts/local") -> None:
        self.prompts_dir = prompts_dir
        self._prompts: dict[str, str] = {}

    def initialize(self) -> None:
        self._prompts = {}
        if not os.path.exists(self.prompts_dir):
            logger.warning("Prompts directory not found: %s", self.prompts_dir)
            return

        for agent_dir in os.listdir(self.prompts_dir):
            agent_path = os.path.join(self.prompts_dir, agent_dir)
            if not os.path.isdir(agent_path):
                continue
            for filename in os.listdir(agent_path):
                if filename.endswith((".md", ".txt")):
                    prompt_type = filename.rsplit(".", 1)[0]
                    prompt_name = f"{agent_dir}/{prompt_type}"
                    with open(os.path.join(agent_path, filename), encoding="utf-8") as f:
                        self._prompts[prompt_name] = f.read().strip()

        logger.info("LocalFilePromptProvider loaded %d prompts", len(self._prompts))

    def get_prompt(self, name: str) -> str:
        if name not in self._prompts:
            raise KeyError(f"Prompt not found: {name}. Available: {list(self._prompts.keys())}")
        return self._prompts[name]

    def compile_prompt(self, prompt: str, variables: dict[str, Any]) -> str:
        return _compile_template(prompt, variables)


# ── Database Provider ──────────────────────────────────────────────────────

class DatabasePromptProvider(PromptProvider):
    """Database-backed provider using prompt_templates table with A/B selection."""

    def __init__(self) -> None:
        self._db: Any = None
        self._cache: dict[str, tuple[Any, float]] = {}
        self._cache_ttl = 300  # 5 minutes

    def initialize(self) -> None:
        self._cache = {}
        logger.info("DatabasePromptProvider initialized")

    def set_db_client(self, db_client: Any) -> None:
        """Set the Prisma database client."""
        self._db = db_client

    def get_prompt(self, name: str) -> Any:
        import random
        import time

        # Check cache
        if name in self._cache:
            cached_data, cached_time = self._cache[name]
            if time.time() - cached_time < self._cache_ttl:
                return cached_data

        if not self._db:
            raise RuntimeError(
                "Database client not set. Call set_db_client() first or use provider chain with local fallback."
            )

        try:
            import asyncio

            loop = asyncio.get_event_loop()
            candidates = loop.run_until_complete(
                self._db.prompttemplate.find_many(
                    where={"name": name, "label": "production", "isActive": True},
                    order={"version": "desc"},
                )
            )

            if not candidates:
                raise KeyError(f"No active production prompt found for: {name}")

            # A/B weighted selection
            if len(candidates) == 1:
                selected = candidates[0]
            else:
                total_weight = sum(c.abWeight for c in candidates)
                roll = random.random() * total_weight  # nosec B311
                cumulative = 0
                selected = candidates[0]
                for c in candidates:
                    cumulative += c.abWeight
                    if roll < cumulative:
                        selected = c
                        break

            result = {
                "content": selected.content,
                "id": selected.id,
                "version": selected.version,
                "name": selected.name,
            }

            self._cache[name] = (result, time.time())
            return result
        except KeyError:
            raise
        except Exception as e:
            logger.error("DatabasePromptProvider.get_prompt failed: %s", e)
            raise

    def compile_prompt(self, prompt: Any, variables: dict[str, Any]) -> str:
        content = prompt.get("content", "") if isinstance(prompt, dict) else str(prompt)
        return _compile_template(content, variables)


# ── Provider Chain ─────────────────────────────────────────────────────────

class PromptProviderChain(PromptProvider):
    """Chain of providers with ordered fallback."""

    def __init__(self, providers: list[PromptProvider]) -> None:
        self.providers = providers
        self.initialized_providers: list[PromptProvider] = []

    def initialize(self) -> None:
        self.initialized_providers = []
        for provider in self.providers:
            try:
                provider.initialize()
                self.initialized_providers.append(provider)
            except Exception as e:
                logger.warning("Chain init failed for %s: %s", type(provider).__name__, e)

        if not self.initialized_providers:
            raise RuntimeError("No prompt providers could be initialized")

    def get_prompt(self, name: str) -> Any:
        last_error: Exception | None = None
        for provider in self.initialized_providers:
            try:
                return provider.get_prompt(name)
            except Exception as e:
                last_error = e
                continue
        provider_names = [type(p).__name__ for p in self.initialized_providers]
        raise RuntimeError(
            f"Prompt '{name}' not found in any provider: {provider_names}. Last error: {last_error}"
        ) from last_error

    def compile_prompt(self, prompt: Any, variables: dict[str, Any]) -> str:
        last_error: Exception | None = None
        for provider in self.initialized_providers:
            try:
                return provider.compile_prompt(prompt, variables)
            except Exception as e:
                last_error = e
                continue
        raise RuntimeError("Failed to compile prompt with any provider") from last_error


# ── Prompt Manager ─────────────────────────────────────────────────────────

class PromptManager:
    """High-level prompt management with usage tracking."""

    def __init__(self, provider: PromptProvider) -> None:
        self.provider = provider
        self._used_templates: dict[str, dict[str, Any]] = {}

    def initialize(self) -> None:
        self.provider.initialize()
        self._used_templates = {}

    def get_prompt(self, name: str) -> Any:
        """Get a prompt by name, tracking the selected template."""
        prompt = self.provider.get_prompt(name)
        if isinstance(prompt, dict) and "id" in prompt:
            self._used_templates[name] = {
                "id": prompt["id"],
                "version": prompt.get("version"),
                "name": prompt.get("name", name),
            }
        return prompt

    def compile_prompt(self, name: str, variables: dict[str, Any]) -> str:
        """Get and compile a prompt with variables."""
        prompt = self.get_prompt(name)
        compiled = self.provider.compile_prompt(prompt, variables)
        if not compiled or not compiled.strip():
            raise RuntimeError(f"Compiled prompt for '{name}' is empty")
        return compiled

    def get_used_templates(self) -> dict[str, dict[str, Any]]:
        """Return all template IDs selected during this session."""
        return dict(self._used_templates)

    def record_usages(self, db_client: Any, job_id: str | None = None) -> None:
        """Persist usage records into prompt_template_usages table.

        Fire-and-forget: errors are logged but do not propagate.
        """
        import asyncio

        if not self._used_templates or not db_client:
            return

        try:
            loop = asyncio.get_event_loop()
            for prompt_name, meta in self._used_templates.items():
                template_id = meta.get("id")
                if not template_id:
                    continue
                parts = prompt_name.split("/")
                agent_name = parts[0] if parts else "unknown"
                prompt_role = parts[1] if len(parts) > 1 else "unknown"
                try:
                    loop.run_until_complete(
                        db_client.execute_raw(
                            "INSERT INTO prompt_template_usages (id, template_id, job_id, agent_name, prompt_role) "
                            "VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4)",
                            template_id,
                            job_id,
                            agent_name,
                            prompt_role,
                        )
                    )
                except Exception:  # nosec B110
                    pass  # Non-critical
        except Exception as e:
            logger.warning("record_usages failed: %s", e)


# ── Factory ────────────────────────────────────────────────────────────────

def create_prompt_manager(provider_config: str = "database,local") -> PromptManager:
    """Create a PromptManager from a comma-separated provider config.

    Examples:
        "database"         — database only
        "database,local"   — try database first, fallback to local files
        "local"            — local files only
    """
    provider_factories: dict[str, type[PromptProvider]] = {
        "database": DatabasePromptProvider,
        "db": DatabasePromptProvider,
        "local": LocalFilePromptProvider,
        "file": LocalFilePromptProvider,
    }

    provider_names = [n.strip() for n in provider_config.split(",")]
    providers: list[PromptProvider] = []

    for name in provider_names:
        if name not in provider_factories:
            raise ValueError(f"Unknown provider: {name}. Supported: {list(provider_factories.keys())}")
        providers.append(provider_factories[name]())

    if len(providers) == 1:
        return PromptManager(providers[0])
    return PromptManager(PromptProviderChain(providers))


# ── Singleton ──────────────────────────────────────────────────────────────

_global_prompt_manager: PromptManager | None = None


def get_prompt_manager() -> PromptManager:
    """Get or create the global prompt manager using PROMPT_PROVIDER env var."""
    global _global_prompt_manager
    if _global_prompt_manager is None:
        provider_config = os.getenv("PROMPT_PROVIDER", "database,local")
        _global_prompt_manager = create_prompt_manager(provider_config)
        _global_prompt_manager.initialize()
    return _global_prompt_manager


# ── Helpers ────────────────────────────────────────────────────────────────

def _compile_template(template: str, variables: dict[str, Any]) -> str:
    """Compile a template using {{variable}} syntax."""
    clean_vars: dict[str, str] = {}
    for k, v in variables.items():
        if v is None:
            clean_vars[k] = ""
        elif isinstance(v, (list, tuple)):
            clean_vars[k] = ", ".join(str(x) for x in v if x is not None)
        else:
            clean_vars[k] = str(v)

    # Escape single braces, then convert {{variable}} to {variable}
    escaped = template.replace("{", "{{").replace("}", "}}")
    formatted = re.sub(r"\{\{\{\{(\w+)\}\}\}\}", r"{\1}", escaped)
    return formatted.format(**clean_vars)
