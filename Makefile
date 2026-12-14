MOCHA = npx mocha
MOCHA_REPORTER = spec
NYC = npx nyc

check:
	@npm run lint

# the redis and mongo servers; CC_REDIS_PORT / CC_MONGO_PORT move their ports
integration:
	@$(MOCHA) test/integration --exit --timeout 20000 -r should -R $(MOCHA_REPORTER)

test-security:
	@$(MOCHA) test/security --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-memory:
	@CAMINTE_DRIVER=memory $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test: test-memory test-security

test-all: test-sqlite test-mysql test-redis test-mongo

test-mysql:
	@CAMINTE_DRIVER=mysql $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-mariadb:
	@CAMINTE_DRIVER=mariadb $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-sqlite:
	@CAMINTE_DRIVER=sqlite $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-postgres:
	@CAMINTE_DRIVER=postgres $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-firebird:
	@CAMINTE_DRIVER=firebird $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-redis:
	@CAMINTE_DRIVER=redis $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-mongo:
	@CAMINTE_DRIVER=mongo $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-tingo:
	@CAMINTE_DRIVER=tingo $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-rethinkdb:
	@CAMINTE_DRIVER=rethinkdb $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-neo4j:
	@CAMINTE_DRIVER=neo4j $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

test-arango:
	@CAMINTE_DRIVER=arango $(MOCHA) test/test.js --exit --timeout 5000 -r should -R $(MOCHA_REPORTER)

clear:
	@rm -rf coverage

.PHONY: check integration test test-all test-security test-memory clear
