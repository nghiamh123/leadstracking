import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage } from 'node:http';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // Mặc định 100kb là quá nhỏ cho POST /api/gsc/ingest: Apps Script gửi tới 5000
  // từ khoá/lần (~600kb). Nginx phía trước giới hạn ~1mb nên để 2mb ở đây.
  app.useBodyParser('json', { limit: '2mb' });
  // Script lt.js trên website gửi JSON dạng text/plain (xem signals/parse-signal.ts). Chỉ mở cho đúng
  // endpoint này; các route khác vẫn chỉ nhận application/json.
  app.useBodyParser('text', {
    limit: '8kb',
    type: (req: IncomingMessage) => req.url?.split('?')[0] === '/api/signals',
  });
  // Tin X-Forwarded-For khi request đi qua nginx cùng máy, để req.ip là IP thật của khách.
  app.set('trust proxy', 'loopback');

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  const allowedOrigins = (
    config.get<string>('CORS_ORIGINS') ?? 'http://localhost:5173'
  )
    .split(',')
    .map((o) => o.trim());
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Phễu Chuyển Đổi API')
    .setDescription(
      'API nội bộ đo lường chuyển đổi Traffic -> Lead -> Đơn hàng',
    )
    .setVersion('1.0')
    .addCookieAuth('access_token')
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = config.get<number>('PORT') ?? 3000;
  await app.listen(port);
}
await bootstrap();
