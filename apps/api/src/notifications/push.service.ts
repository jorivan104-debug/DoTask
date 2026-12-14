import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import type { PushSubscriptionInput } from '@dotask/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface PushPayload {
  title: string;
  body: string;
  /** Ruta de la app que se abre al tocar la notificación. */
  url: string;
  /** Notificaciones con el mismo tag se reemplazan en el dispositivo. */
  tag?: string;
  /** reminder | overdue | digest | test: la app abierta elige el sonido con esto. */
  kind?: string;
}

/** El servicio de push respondió que la suscripción ya no existe. */
const GONE_STATUS = new Set([404, 410]);
const VAPID_SETTING = 'vapid';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/**
 * Envía notificaciones Web Push (VAPID) a los navegadores y celulares del usuario:
 * Android (Chrome / app TWA), iPhone (PWA en pantalla de inicio, iOS 16.4+) y escritorio.
 *
 * Claves: usa VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY si están definidas; si no, las genera
 * una sola vez y las guarda en la base de datos, así el push funciona sin configuración.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  publicKey: string | null = null;

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {
    // Si vienen por entorno quedan listas desde ya (también en pruebas).
    const fromEnv = this.envKeys();
    if (fromEnv) this.useKeys(fromEnv);
  }

  async onModuleInit() {
    if (this.publicKey || this.config.get('NODE_ENV') === 'test') return;
    try {
      this.useKeys(await this.storedOrNewKeys());
    } catch (error) {
      this.logger.error(`No se pudieron preparar las claves VAPID: ${(error as Error).message}`);
    }
  }

  get isConfigured() {
    return this.publicKey !== null;
  }

  private envKeys(): VapidKeys | null {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY');
    return publicKey && privateKey ? { publicKey, privateKey } : null;
  }

  private async storedOrNewKeys(): Promise<VapidKeys> {
    const stored = await this.prisma.appSetting.findUnique({ where: { key: VAPID_SETTING } });
    if (stored) return stored.value as unknown as VapidKeys;
    const keys = webpush.generateVAPIDKeys();
    // Si otra réplica las creó a la vez, gana la primera y se usan esas.
    const saved = await this.prisma.appSetting.upsert({
      where: { key: VAPID_SETTING },
      create: { key: VAPID_SETTING, value: { ...keys } },
      update: {},
    });
    this.logger.log('Claves VAPID generadas y guardadas en la base de datos');
    return saved.value as unknown as VapidKeys;
  }

  private useKeys(keys: VapidKeys) {
    const subject = this.config.get<string>('VAPID_SUBJECT', 'mailto:soporte@app-sprint.com');
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    this.publicKey = keys.publicKey;
  }

  /** Un endpoint pertenece a un único dispositivo; si cambia de usuario, se reasigna. */
  subscribe(userId: string, input: PushSubscriptionInput) {
    const data = {
      userId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.userAgent ?? null,
    };
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { endpoint: input.endpoint, ...data },
      update: data,
      select: { id: true, createdAt: true },
    });
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  countForUser(userId: string) {
    return this.prisma.pushSubscription.count({ where: { userId } });
  }

  /** Envía a todos los dispositivos de los usuarios. Devuelve cuántos envíos se entregaron. */
  async sendToUsers(userIds: string[], payload: PushPayload): Promise<number> {
    if (!this.isConfigured || userIds.length === 0) return 0;
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: { in: [...new Set(userIds)] } },
    });
    const body = JSON.stringify(payload);
    let delivered = 0;
    await Promise.all(
      subscriptions.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            body,
            { TTL: 60 * 60, urgency: 'high' },
          );
          delivered += 1;
          await this.prisma.pushSubscription.update({
            where: { id: s.id },
            data: { lastUsedAt: new Date() },
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status && GONE_STATUS.has(status)) {
            await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
          } else {
            this.logger.warn(`Push fallido (${status ?? 'sin estado'}): ${(error as Error).message}`);
          }
        }
      }),
    );
    return delivered;
  }
}
