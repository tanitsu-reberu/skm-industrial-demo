-- Additive: public site presentation and maintenance controls.
CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    snow_enabled INTEGER NOT NULL DEFAULT 1 CHECK (snow_enabled IN (0, 1)),
    snow_intensity INTEGER NOT NULL DEFAULT 35 CHECK (snow_intensity BETWEEN 0 AND 100),
    maintenance_enabled INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_enabled IN (0, 1)),
    maintenance_title TEXT NOT NULL DEFAULT 'Сайт на техническом обслуживании',
    maintenance_message TEXT NOT NULL DEFAULT 'Мы обновляем сайт и скоро вернёмся. Если вопрос срочный — позвоните или напишите нам.',
    maintenance_until TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
