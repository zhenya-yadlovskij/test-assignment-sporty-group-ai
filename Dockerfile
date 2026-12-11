FROM eclipse-temurin:25-jdk AS build

WORKDIR /workspace

COPY gradlew settings.gradle build.gradle ./
COPY gradle ./gradle
COPY backend/build.gradle ./backend/build.gradle
COPY mock-f1-service/build.gradle ./mock-f1-service/build.gradle
RUN chmod +x gradlew

COPY backend/src ./backend/src
COPY mock-f1-service/src ./mock-f1-service/src

RUN ./gradlew --no-daemon :backend:bootJar :mock-f1-service:bootJar

FROM eclipse-temurin:25-jre AS runtime-base

RUN apt-get update \
    && apt-get install --no-install-recommends --yes curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM runtime-base AS backend

COPY --from=build /workspace/backend/build/libs/backend.jar /app/app.jar

ENTRYPOINT ["java", "-jar", "/app/app.jar"]

FROM runtime-base AS mock-f1-service

COPY --from=build /workspace/mock-f1-service/build/libs/mock-f1-service.jar /app/app.jar

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
