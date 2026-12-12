#!/usr/bin/env bash
# Builds the site the suite runs against, in a DDEV project: an Umbraco site made with `dotnet new umbraco` from the
# official templates, with the official starter kit for its front end, installed unattended on SQLite, published and
# run in the Production environment by the project's web container:
#
#   - https://<project>.ddev.site/          the site (the starter kit's pages: Home, Products, People, About Us,
#                                            Blog, Contact); the router of the container tool sends the project's
#                                            address to the site's port, 5000;
#   - https://<project>.ddev.site/umbraco   the back office.
#
# The .NET SDK (MIT) is copied from its official image into the web image: no .NET on the machine. NuGet keeps its
# downloads in the project (.nuget/; a build again in the same folder reuses them, removing the folder removes them).
# The database is SQLite, in data/ of the project. The web container is capped at WEB_MEMORY.
#
# Settings (environment variables, all optional):
#   PROJECT_NAME      the DDEV project name                                          (default umbracosteps)
#   SITE_DIR          the project folder                                             (default a new temporary folder)
#   UMBRACO_VERSION   the release of the official templates, and so of the site: 19.0.0, the current one, or a
#                     17.x release, the long-term-support line                       (default 19.0.0)
#   DOTNET_VERSION    the .NET release of the SDK image: 11.0 for Umbraco 18 and 19, 10.0 for 17
#                                                                                    (default: from UMBRACO_VERSION)
#   STARTER_KIT_VERSION  the release of the official starter kit, of the same major release as the site
#                     (the templates of 19.0.0 name the starter kit 18.0.0, which cannot go with 19)
#                                                                                    (default <major>.0.0)
#   ACCOUNT_PASSWORD  the password of the accounts below                            (default dD.123123ddd)
#   WEB_MEMORY        the memory cap of the web container                           (default 1536m)
#   ACCOUNTS_ONLY     1: build nothing, put the accounts of the site in SITE_DIR back as below
#   COUNTS_ONLY       1: build nothing, print what the site of SITE_DIR holds (documents, media, members, users, ...)
#   TIDY_ONLY         1: build nothing, remove what a stopped run of the suite may leave (documents and media named
#                     "Webship ...", members "webship-...")
#   START_LOCK        a lock file to hold (flock) around the start of the project, on a machine where other builds
#                     start projects too                                             (default none)
#
# The accounts are configuration: this script makes them, through the site's own Management API, and cucumber.js
# names them; the features never create or delete one. Each signs in with its email address.
#   administrator@example.com  Administrators  (the account of the unattended install)
#   editor@example.com         Editors         (creates, updates and publishes content)
#   writer@example.com         Writers         (creates and updates content, may not publish it)
#   member@example.com         a member of the site, in the member group Subscribers
#
# No hosted service, no account anywhere, nothing that is not open source.
set -euo pipefail

PROJECT_NAME="${PROJECT_NAME:-umbracosteps}"
UMBRACO_VERSION="${UMBRACO_VERSION:-19.0.0}"
ACCOUNT_PASSWORD="${ACCOUNT_PASSWORD:-dD.123123ddd}"
WEB_MEMORY="${WEB_MEMORY:-1536m}"
SITE_DIR="${SITE_DIR:-$(mktemp -d)}"
PACK_SITE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../site" && pwd)"
APP_NAME="TestSite"
HOST="${PROJECT_NAME}.ddev.site"
APP_URL="https://${HOST}"
ROOT="/var/www/html"
PORT="5000"

case "$UMBRACO_VERSION" in [0-9]*.[0-9]*.[0-9]*) ;; *) echo "UMBRACO_VERSION is a release such as 19.0.0, not ${UMBRACO_VERSION}." >&2; exit 1 ;; esac
if [ -z "${DOTNET_VERSION:-}" ]; then
  case "${UMBRACO_VERSION%%.*}" in
    17) DOTNET_VERSION="10.0" ;;
    *) DOTNET_VERSION="11.0" ;;
  esac
fi

# The site's own Management API, signed in as the installer's account; the password on standard input.
site_api() {
  printf '%s\n' "$ACCOUNT_PASSWORD" | python3 "${PACK_SITE}/umbraco-site.py" "$1" "$APP_URL"
}

# Wait until the site answers its home page (from inside the web container).
wait_for_site() {
  local attempt code
  for attempt in $(seq 1 180); do
    code="$(ddev exec "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${PORT}/" < /dev/null 2>/dev/null | tr -d '\r' || true)"
    if [ "$code" = "200" ]; then
      return 0
    fi
    sleep 2
  done
  echo "The site did not come up; the end of the web container's log:" >&2
  ddev logs --tail 80 < /dev/null >&2 || true
  return 1
}

mkdir -p "$SITE_DIR"
cd "$SITE_DIR"

if [ "${COUNTS_ONLY:-}" = "1" ]; then
  site_api counts
  exit 0
fi

if [ "${TIDY_ONLY:-}" = "1" ]; then
  site_api tidy
  exit 0
fi

if [ "${ACCOUNTS_ONLY:-}" = "1" ]; then
  site_api accounts
  echo "The accounts of ${APP_URL} are put back (administrator, editor, writer, and the member)."
  exit 0
fi

# A project of this name from an earlier build goes first, with its containers.
if ddev describe "$PROJECT_NAME" > /dev/null 2>&1; then
  ddev delete -Oy "$PROJECT_NAME" < /dev/null
fi
# The NuGet downloads of an earlier build in this folder (.nuget/) are kept.
rm -rf app publish data .app-ready .ddev

# A generic project: the web container runs the site as a daemon and the router sends the project's address to its
# port; no database of the container tool's own (the site keeps its data in SQLite), Node.js 24 for a test suite run
# in the web container.
mkdir -p app data
ddev config --project-type=generic --webserver-type=generic --docroot=app --project-name="$PROJECT_NAME" \
  --omit-containers=db --nodejs-version=24 < /dev/null

mkdir -p .ddev/web-build
cat > .ddev/config.umbraco.yaml <<YAMLEOF
# Umbraco in this project. Written by the build script of the step pack; build again rather than editing by hand. The
# web container serves no files of its own: the router sends ports 80 and 443 of the project's address to the site,
# which the web container runs as a daemon once it is published (.app-ready), in the Production environment, behind
# the router's HTTPS (the forwarded headers give the address the browser uses). The site keeps its SQLite database in
# data/, and NuGet keeps its downloads in the project (.nuget/). The unattended install reads the first account from
# data/install.env, which the build removes once the site is installed.
web_extra_exposed_ports:
  - name: umbraco
    container_port: ${PORT}
    http_port: 80
    https_port: 443
web_extra_daemons:
  - name: umbraco
    command: "bash -c 'while [ ! -f ${ROOT}/.app-ready ]; do sleep 2; done; if [ -f ${ROOT}/data/install.env ]; then set -a; . ${ROOT}/data/install.env; set +a; fi; cd ${ROOT}/publish && exec dotnet ${APP_NAME}.dll'"
    directory: ${ROOT}
web_environment:
  - ASPNETCORE_ENVIRONMENT=Production
  - ASPNETCORE_HTTP_PORTS=${PORT}
  - ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
  - ConnectionStrings__umbracoDbDSN=Data Source=${ROOT}/data/Umbraco.sqlite.db;Cache=Shared;Foreign Keys=True;Pooling=True
  - ConnectionStrings__umbracoDbDSN_ProviderName=Microsoft.Data.Sqlite
  - Umbraco__CMS__Global__InstallMissingDatabase=true
  - Umbraco__CMS__Unattended__InstallUnattended=true
  - Umbraco__CMS__Unattended__UpgradeUnattended=true
  - Umbraco__CMS__WebRouting__UmbracoApplicationUrl=${APP_URL}
  - NUGET_PACKAGES=${ROOT}/.nuget/packages
  - DOTNET_CLI_TELEMETRY_OPTOUT=1
  - DOTNET_NOLOGO=1
  - DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1
YAMLEOF
cat > .ddev/docker-compose.memory.yaml <<YAMLEOF
# The memory cap of the web container (the SDK's build and the site), written by the build script of the step pack.
services:
  web:
    mem_limit: ${WEB_MEMORY}
YAMLEOF
cat > .ddev/web-build/Dockerfile.umbraco <<DOCKEREOF
# The .NET SDK of the site (${DOTNET_VERSION}), copied from its official image. Written by the build script of the
# step pack.
COPY --from=mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION} /usr/share/dotnet /usr/share/dotnet
ENV DOTNET_ROOT=/usr/share/dotnet DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
RUN ln -sf /usr/share/dotnet/dotnet /usr/local/bin/dotnet && dotnet --list-sdks
DOCKEREOF

if [ -n "${START_LOCK:-}" ]; then
  flock -x "$START_LOCK" ddev start -y < /dev/null
else
  ddev start -y < /dev/null
fi
SDK="$(ddev exec "dotnet --version" < /dev/null | tr -d '\r')"
echo "The .NET SDK ${SDK} is in the web container."

echo "Installing the official templates (Umbraco.Templates ${UMBRACO_VERSION})."
ddev exec -d "${ROOT}" "dotnet new install Umbraco.Templates::${UMBRACO_VERSION} --force" < /dev/null
echo "Making the site with dotnet new umbraco and the official starter kit (the first run downloads its packages into .nuget/)."
ddev exec -d "${ROOT}" "dotnet new umbraco -o app -n ${APP_NAME} --starter-kit Umbraco.TheStarterKit --development-database-type SQLite --telemetry-level Minimal --no-restore --force" < /dev/null

# The starter kit at the site's own major release (the templates may name an older one).
STARTER_KIT_VERSION="${STARTER_KIT_VERSION:-${UMBRACO_VERSION%%.*}.0.0}"
sed -i "s|<PackageVersion Include=\"Umbraco.TheStarterKit\" Version=\"[^\"]*\"|<PackageVersion Include=\"Umbraco.TheStarterKit\" Version=\"${STARTER_KIT_VERSION}\"|" app/Directory.Packages.props
grep -q "Umbraco.TheStarterKit\" Version=\"${STARTER_KIT_VERSION}\"" app/Directory.Packages.props

echo "Publishing the site (Release)."
ddev exec -d "${ROOT}/app" "dotnet publish -c Release -o ${ROOT}/publish -nologo" < /dev/null

# The unattended install: the first account, read by the site's daemon from a file only the project's user reads,
# removed once the site is installed.
( umask 077; printf 'Umbraco__CMS__Unattended__UnattendedUserName=Administrator\nUmbraco__CMS__Unattended__UnattendedUserEmail=administrator@example.com\nUmbraco__CMS__Unattended__UnattendedUserPassword=%s\n' "$ACCOUNT_PASSWORD" > data/install.env )
touch .app-ready
echo "Installing the site (unattended, on SQLite) and its starter kit."
wait_for_site
rm -f data/install.env

echo "Making the accounts through the site's Management API."
site_api accounts

if [ -n "${GITHUB_ENV:-}" ]; then
  echo "LAUNCH_URL=$APP_URL" >> "$GITHUB_ENV"
fi
VERSION="$(sed -n 's/.*Include="Umbraco.Cms" Version="\([^"]*\)".*/\1/p' app/*.csproj app/Directory.Packages.props 2>/dev/null | head -n 1)"
echo "Built Umbraco ${VERSION:-${UMBRACO_VERSION}} with the starter kit on .NET (SDK ${SDK}) at ${APP_URL}, its back office at ${APP_URL}/umbraco."
