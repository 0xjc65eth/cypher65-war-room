"""A cloud deploy has no anonymous operator: tests of the cloud guards act as
an operator holding API_KEY, the way a real Render deploy is administered."""
CLOUD_OPERATOR_KEY = "cloud-operator-test-key"


def act_as_cloud_operator(client, monkeypatch):
    monkeypatch.setenv("API_KEY", CLOUD_OPERATOR_KEY)
    client.environ_base["HTTP_X_API_KEY"] = CLOUD_OPERATOR_KEY
    return client
