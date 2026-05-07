import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global prefix
  app.setGlobalPrefix('api', { exclude: ['health'] });

  // CORS — credentials are allowed ONLY when a specific origin is configured
  const corsOrigin = process.env.CORS_ORIGIN || '*';
  const allowsCredentials = corsOrigin !== '*' && corsOrigin !== 'true';
  app.enableCors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: allowsCredentials,
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  const port = process.env.PORT || 3001;
  await app.listen(port);
  console.log(`CineFlow backend running on http://localhost:${port}/api`);
}

bootstrap();
